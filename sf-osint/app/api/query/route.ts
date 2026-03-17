import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { store } from "@/lib/store";
import { sseBroker } from "@/lib/sse";
import { startEngine, startBoloScanLoop } from "@/lib/engine";
import { Bolo } from "@/lib/types";

export const dynamic = "force-dynamic";

const API_KEYS = (process.env.GEMINI_API_KEY || "").split(",").map(k => k.trim()).filter(Boolean);
const clients: GoogleGenAI[] = [];
let keyIndex = 0;
function getClient(): GoogleGenAI {
  if (API_KEYS.length === 0) throw new Error("GOOGLE_API_KEY not set");
  if (clients.length === 0) {
    for (const key of API_KEYS) clients.push(new GoogleGenAI({ apiKey: key }));
  }
  const c = clients[keyIndex % clients.length];
  keyIndex++;
  return c;
}

// Helper to create BOLO from description
function createBoloResponse(queryText: string): NextResponse {
  const lowerQuery = queryText.toLowerCase();
  
  // Enhanced vehicle detection including autonomous vehicles
  const colors = ["red","blue","black","white","silver","gray","grey","green","yellow","orange","brown","tan","gold","maroon","beige","purple"];
  const makes = ["waymo","cruise","zoox","nissan","toyota","honda","ford","chevy","chevrolet","bmw","tesla","audi","mercedes","lexus","hyundai","kia","subaru","mazda","jeep","dodge","ram","gmc","cadillac","volvo","porsche","volkswagen","vw"];
  const vehicleModels = ["sedan","suv","truck","van","coupe","hatchback","pickup","motorcycle","convertible","wagon","minivan","crossover","roadster","autonomous","self-driving"];
  const words = lowerQuery.split(/\s+/);
  
  const foundColor = colors.find(c => words.includes(c)) || undefined;
  const foundMake = makes.find(m => words.includes(m)) || undefined;
  const foundModel = vehicleModels.find(m => words.includes(m)) || undefined;
  const plateMatch = queryText.match(/\b(\d[A-Z]{2,3}\d{3,4}|[A-Z]{1,3}\d{3,4})\b/i);
  const foundPlate = plateMatch ? plateMatch[1] : undefined;
  const dirMatch = lowerQuery.match(/\b(heading|toward|towards|going)\s+(north|south|east|west|downtown|uptown|[a-z]+)\b/);
  const foundDirection = dirMatch ? dirMatch[0] : undefined;
  
  // Build description
  let boloDesc = [foundColor, foundMake, foundModel].filter(Boolean).join(" ");
  if (!boloDesc) {
    // Fallback: strip tracking verbs and use what's left
    boloDesc = queryText.replace(/^(track|find|locate|watch for|look for|search for|bolo|\/bolo|\/track|\/find)\s*/i, "").trim();
  }

  const bolo: Bolo = {
    id: "bolo_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
    description: boloDesc,
    color: foundColor,
    make: foundMake,
    model: foundModel,
    plate: foundPlate,
    direction: foundDirection,
    status: "active",
    createdAt: new Date().toISOString(),
    sightings: [],
  };

  store.bolos.set(bolo.id, bolo);
  sseBroker.broadcast("bolo:new", bolo);
  startBoloScanLoop(); // Ensure scan loop is running
  console.log("[BOLO] Created from query:", bolo.description);

  return NextResponse.json({
    answer: `🚨 BOLO ISSUED\n\nNow tracking: ${boloDesc}\n\nAll ${store.cameras.size} camera feeds and scanner channels are being monitored. You'll receive real-time alerts on any sighting.${foundDirection ? `\n\nLast reported heading: ${foundDirection}` : ""}`,
    flyTo: null,
    highlightIds: [],
    filterType: null,
    threatLevel: "elevated",
    bolo,
    recommendations: [
      `${store.cameras.size} cameras scanning for ${boloDesc}`,
      "30 cameras analyzed every 10 seconds",
      `Use /clear ${bolo.id} to stop tracking`,
    ],
  });
}

export async function POST(request: Request) {
  startEngine();

  const { query } = await request.json();
  if (!query || typeof query !== "string") {
    return NextResponse.json({ error: "Missing query" }, { status: 400 });
  }

  const lowerQuery = query.toLowerCase().trim();

  // ═══ SLASH COMMANDS — bypass AI entirely ═══
  
  // /bolo <description> — force create a BOLO
  if (lowerQuery.startsWith("/bolo ")) {
    const desc = query.slice(6).trim();
    return createBoloResponse(desc);
  }

  // /track <description> — alias for /bolo
  if (lowerQuery.startsWith("/track ")) {
    const desc = query.slice(7).trim();
    return createBoloResponse(desc);
  }

  // /find <description> — alias for /bolo
  if (lowerQuery.startsWith("/find ")) {
    const desc = query.slice(6).trim();
    return createBoloResponse(desc);
  }

  // /clear <bolo_id | "all"> — clear BOLOs
  if (lowerQuery.startsWith("/clear ")) {
    const target = lowerQuery.slice(7).trim();
    if (target === "all") {
      for (const bolo of store.bolos.values()) {
        bolo.status = "cleared";
        store.bolos.set(bolo.id, bolo);
      }
      return NextResponse.json({
        answer: "All BOLOs cleared.",
        flyTo: null, highlightIds: [], filterType: null, threatLevel: "low", recommendations: [],
      });
    } else {
      const bolo = store.bolos.get(target);
      if (bolo) {
        bolo.status = "cleared";
        store.bolos.set(bolo.id, bolo);
        return NextResponse.json({
          answer: `BOLO "${bolo.description}" cleared.`,
          flyTo: null, highlightIds: [], filterType: null, threatLevel: "low", recommendations: [],
        });
      }
    }
  }

  // /status — show system status
  if (lowerQuery === "/status" || lowerQuery === "/bolos") {
    const activeBolos = store.getActiveBolos();
    const hypotheses = store.getActiveHypotheses();
    return NextResponse.json({
      answer: `System Status:\n• ${activeBolos.length} active BOLO(s)\n• ${hypotheses.length} active incident(s)\n• ${store.cameras.size} cameras online`,
      flyTo: null, highlightIds: [], filterType: null, threatLevel: activeBolos.length > 0 ? "elevated" : "low",
      recommendations: activeBolos.map(b => `${b.description}: ${b.sightings.length} sighting(s)`),
    });
  }

  // /help — show available commands
  if (lowerQuery === "/help" || lowerQuery === "/?") {
    return NextResponse.json({
      answer: "Slash Commands:\n• /bolo <desc> — Create BOLO (e.g., /bolo red Tesla)\n• /track <desc> — Alias for /bolo\n• /find <desc> — Alias for /bolo\n• /move <place> — Fly to location\n• /clear all — Clear all BOLOs\n• /status — Show system status\n• /bolos — Show active BOLOs",
      flyTo: null, highlightIds: [], filterType: null, threatLevel: "low", recommendations: [],
    });
  }

  // ═══ Smart BOLO detection ═══
  const hasTrackVerb = /\b(track|bolo|find|locate|watch for|look for|lookout|search for|spot|flag|alert|monitor)\b/.test(lowerQuery);
  const hasVehicle = /\b(car|vehicle|truck|van|suv|sedan|coupe|hatchback|pickup|motorcycle|bike|waymo|cruise|zoox|autonomous|self.?driving|nissan|toyota|honda|ford|chevy|chevrolet|bmw|tesla|audi|mercedes|lexus|hyundai|kia|subaru|mazda|jeep|dodge|ram|gmc|cadillac|volvo|porsche|plate|license)\b/i.test(lowerQuery);
  const hasColor = /\b(red|blue|black|white|silver|gray|grey|green|yellow|orange|brown|tan|gold|maroon|beige|purple)\b/.test(lowerQuery);
  const hasPerson = /\b(person|man|woman|suspect|individual|pedestrian|wearing|hoodie|jacket)\b/.test(lowerQuery);
  const isBoloCommand = hasTrackVerb && (hasVehicle || hasColor || hasPerson);

  if (isBoloCommand) {
    return createBoloResponse(query);
  }

  const hypotheses = store.getActiveHypotheses();
  const transcripts = store.getRecentTranscripts(10);

  const hypothesesSummary = hypotheses.map((h) => ({
    id: h.id,
    type: h.type,
    severity: h.severity,
    confidence: h.confidence,
    state: h.state,
    location: h.locationLabel,
    lat: h.lat,
    lng: h.lng,
    description: h.description,
    sources: [...new Set(h.evidence.map((e) => e.source))],
    evidenceCount: h.evidence.length,
    detectedAt: h.detectedAt,
  }));

  const transcriptSummary = transcripts.map((t) => ({
    text: t.text?.slice(0, 200),
    incidents: t.incidents,
    timestamp: t.timestamp,
  }));

  const activeBolos = store.getActiveBolos();
  const boloSummary = activeBolos.map(function(b) {
    return {
      id: b.id,
      description: b.description,
      color: b.color,
      make: b.make,
      model: b.model,
      plate: b.plate,
      status: b.status,
      sightings: b.sightings.length,
      lastSighting: b.sightings.length > 0 ? b.sightings[b.sightings.length - 1] : null,
    };
  });

  const systemPrompt = "You are the AI analyst for SF OSINT Fusion Center, a real-time city intelligence platform monitoring San Francisco. You have access to live incident data from traffic cameras (AI vision), police/fire scanners (AI audio), 511 traffic API, and dispatch records.\n\nCurrent active incidents:\n" + JSON.stringify(hypothesesSummary, null, 2) + "\n\nRecent scanner transcripts:\n" + JSON.stringify(transcriptSummary, null, 2) + (boloSummary.length > 0 ? "\n\nActive BOLO tracking targets:\n" + JSON.stringify(boloSummary, null, 2) : "") + "\n\nCurrent time: " + new Date().toISOString() + "\n\nThe user is an analyst at the YC office (37.7604, -122.3886) in SoMa/Dogpatch area.\n\n" +
    "Respond with ONLY valid JSON in this exact format:\n" +
    '{"answer": "string", "flyTo": {"lat": number, "lng": number} | null, "highlightIds": ["id1"] | [], "filterType": "accident"|"fire"|"congestion"|null, "threatLevel": "low"|"moderate"|"elevated"|"high"|"critical", "recommendations": ["string"] | []}\n\n' +
    "Guidelines:\n" +
    "- answer: Be concise, direct, tactical. Use street names and data. Reference severity/confidence. For BOLOs, report sighting status and last known locations.\n" +
    "- flyTo: ONLY set coords when the user explicitly asks to go/fly/navigate/zoom to a place or says 'show me' a specific incident. Do NOT fly for analytical questions, status queries, tracking commands, or general 'what's happening' queries. When in doubt, set flyTo to null.\n" +
    "- highlightIds: IDs of relevant incidents\n" +
    "- filterType: set if asking about a specific incident type\n" +
    "- threatLevel: assess based on active incidents. Elevate if BOLO targets sighted.\n" +
    "- recommendations: 1-3 short actionable items\n" +
    "- Prioritize incidents within ~1 mile of YC office (lat/lng delta ~0.015)\n" +
    "- Be specific with distances and directions from YC\n" +
    "- For BOLOs: include sighting count, last known location, confidence\n" +
    "- Don't fabricate incidents — say so directly if no data";

  const ai = getClient();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash-lite",
        contents: [
          { role: "user", parts: [{ text: systemPrompt + "\n\nAnalyst query: " + query }] },
        ],
      });

      const text = response.text ?? "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return NextResponse.json({
          answer: "Unable to process query. Please try rephrasing.",
          flyTo: null,
          highlightIds: [],
          filterType: null,
          threatLevel: "low",
          recommendations: [],
        });
      }

      const parsed = JSON.parse(jsonMatch[0]);
      return NextResponse.json(parsed);
    } catch (e: any) {
      const is429 = e?.status === 429 || e?.message?.includes("429") || e?.message?.includes("quota");
      if (is429 && attempt < 2) {
        console.log("[Query] Rate limited, retrying in " + ((attempt + 1) * 15) + "s...");
        await new Promise(r => setTimeout(r, (attempt + 1) * 15000));
        continue;
      }
      console.error("[Query] Error:", e);
      return NextResponse.json({
        answer: "System error processing query. Try again.",
        flyTo: null,
        highlightIds: [],
        filterType: null,
        threatLevel: "low",
        recommendations: [],
      });
    }
  }
}
