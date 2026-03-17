import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { store } from "@/lib/store";
import { sseBroker } from "@/lib/sse";
import { startEngine, startBoloScanLoop } from "@/lib/engine";
import { Bolo } from "@/lib/types";

export const dynamic = "force-dynamic";

let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  if (!client) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GOOGLE_API_KEY not set");
    client = new GoogleGenAI({ apiKey: key });
  }
  return client;
}

let boloCounter = 0;

export async function POST(request: Request) {
  startEngine();

  const { command } = await request.json();
  if (!command || typeof command !== "string") {
    return NextResponse.json({ error: "Missing command" }, { status: 400 });
  }

  try {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Extract vehicle tracking details from this command. Return ONLY valid JSON:\n" +
                '{"color":"string or null","make":"string or null","model":"string or null","plate":"string or null","direction":"string or null","lastKnownLocation":"string or null","description":"one-line human summary of what to look for"}\n\n' +
                "Command: " + command,
            },
          ],
        },
      ],
    });

    const text = response.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json({ error: "Could not parse vehicle details" }, { status: 400 });
    }

    const details = JSON.parse(jsonMatch[0]);

    const bolo: Bolo = {
      id: "bolo_" + Date.now() + "_" + (++boloCounter),
      description: details.description || command,
      color: details.color || undefined,
      make: details.make || undefined,
      model: details.model || undefined,
      plate: details.plate || undefined,
      direction: details.direction || undefined,
      lastKnownLocation: details.lastKnownLocation || undefined,
      status: "active",
      createdAt: new Date().toISOString(),
      sightings: [],
    };

    store.bolos.set(bolo.id, bolo);
    sseBroker.broadcast("bolo:new", bolo);
    startBoloScanLoop(); // Ensure scan loop is running
    console.log("[BOLO] Created:", bolo.description);

    return NextResponse.json({ bolo });
  } catch (e) {
    console.error("[BOLO] Error:", e);
    return NextResponse.json({ error: "Failed to create BOLO" }, { status: 500 });
  }
}

export async function GET() {
  startEngine();
  const bolos = Array.from(store.bolos.values());
  return NextResponse.json({ bolos });
}

export async function DELETE(request: Request) {
  const { id } = await request.json();
  const bolo = store.bolos.get(id);
  if (bolo) {
    bolo.status = "cleared";
    store.bolos.set(id, bolo);
    sseBroker.broadcast("bolo:cleared", bolo);
  }
  return NextResponse.json({ ok: true });
}
