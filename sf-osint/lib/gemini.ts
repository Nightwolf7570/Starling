import Groq from "groq-sdk";
import { GoogleGenAI } from "@google/genai";
import { CameraAnalysis, ScannerTranscript, Bolo } from "./types";

// Groq vision model - Llama 4 Scout supports vision
const GROQ_MODEL_VISION = "meta-llama/llama-4-scout-17b-16e-instruct";

// Gemini models for audio (Groq doesn't support audio input)
const MODEL_SCANNER = "gemini-2.0-flash-lite";

// Groq client
const groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY || "" });

// Gemini client for audio transcription
const geminiKeys = (process.env.GEMINI_API_KEY || "").split(",").map(k => k.trim()).filter(Boolean);
const geminiClients: GoogleGenAI[] = [];
let geminiKeyIndex = 0;

function getGeminiClient(): GoogleGenAI {
  if (geminiKeys.length === 0) throw new Error("GEMINI_API_KEY not set (needed for audio)");
  if (geminiClients.length === 0) {
    for (const key of geminiKeys) {
      geminiClients.push(new GoogleGenAI({ apiKey: key }));
    }
  }
  const client = geminiClients[geminiKeyIndex % geminiClients.length];
  geminiKeyIndex++;
  return client;
}

// Simple rate limiter for Gemini audio calls
const GEMINI_REQUEST_LOG: number[] = [];
const GEMINI_MAX_RPM = 10;

async function waitForGeminiSlot() {
  const now = Date.now();
  while (GEMINI_REQUEST_LOG.length > 0 && GEMINI_REQUEST_LOG[0] < now - 60000) {
    GEMINI_REQUEST_LOG.shift();
  }
  if (GEMINI_REQUEST_LOG.length >= GEMINI_MAX_RPM) {
    const waitMs = GEMINI_REQUEST_LOG[0] + 60000 - now + 500;
    console.log(`[Gemini] Rate limiter: waiting ${(waitMs / 1000).toFixed(1)}s`);
    await new Promise(r => setTimeout(r, waitMs));
  }
  GEMINI_REQUEST_LOG.push(Date.now());
}

/** Retry wrapper with backoff */
async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e: any) {
      const isRateLimit = e?.status === 429 || e?.message?.includes("429") || e?.message?.includes("quota") || e?.message?.includes("rate");
      if (isRateLimit && i < retries) {
        const delay = (i + 1) * 10000;
        console.warn(`[API] Rate limited, retrying in ${delay / 1000}s...`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw e;
    }
  }
  throw new Error("Unreachable");
}

export async function analyzeCamera(
  imageSource: string,
  cameraName: string,
  activeBolos?: Bolo[],
  isUrl: boolean = false
): Promise<CameraAnalysis> {
  let boloSection = "";
  if (activeBolos && activeBolos.length > 0) {
    const boloDescriptions = activeBolos.map(function(b) {
      const parts = [];
      if (b.color) parts.push(b.color);
      if (b.make) parts.push(b.make);
      if (b.model) parts.push(b.model);
      if (b.plate) parts.push("plate: " + b.plate);
      return "- BOLO #" + b.id + ": " + parts.join(" ") + " (" + b.description + ")";
    }).join("\n");
    boloSection = "\n\nACTIVE BOLO ALERTS:\n" + boloDescriptions + "\n\nCheck EVERY vehicle for BOLO matches. Add ANY match to boloMatches array.";
  }

  const prompt = `Analyze this traffic camera from "${cameraName}". Return ONLY JSON:
{"hasIncident":false,"incidents":[],"trafficDensity":"moderate","vehicleCount":0,"boloMatches":[]}
For boloMatches: [{"boloId":"id","confidence":0.8,"details":"what matched","bbox":[ymin,xmin,ymax,xmax]}] where bbox is [ymin,xmin,ymax,xmax] percentages (0-100).`;

  const imageUrl = isUrl ? imageSource : `data:image/jpeg;base64,${imageSource}`;

  try {
    const response = await withRetry(() => groqClient.chat.completions.create({
      model: GROQ_MODEL_VISION,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: imageUrl } },
        ],
      }],
      max_tokens: 512,
    }));

    const text = response.choices[0]?.message?.content ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { hasIncident: false, incidents: [], trafficDensity: "moderate", timestamp: new Date().toISOString() };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    return { ...parsed, timestamp: new Date().toISOString() };
  } catch (e: any) {
    console.error("Groq vision error:", e?.message || e);
    return { hasIncident: false, incidents: [], trafficDensity: "moderate", timestamp: new Date().toISOString() };
  }
}

export interface BoloScanResult {
  matches: Array<{
    cameraName: string;
    boloId: string;
    confidence: number;
    details: string;
    bbox?: [number, number, number, number]; // [ymin, xmin, ymax, xmax] percentages
    cx?: number; // center x of vehicle, percentage 0-100 from left
    cy?: number; // center y of vehicle, percentage 0-100 from top
  }>;
}

/**
 * Batch BOLO scan: scan multiple cameras for BOLO matches.
 * Returns match locations as x,y percentages for annotation.
 */
export async function batchBoloScan(
  cameras: Array<{ name: string; imageUrl: string }>,
  activeBolos: Bolo[]
): Promise<BoloScanResult> {
  if (cameras.length === 0 || activeBolos.length === 0) {
    return { matches: [] };
  }

  const boloDescriptions = activeBolos.map(function(b) {
    const parts = [];
    if (b.color) parts.push(b.color);
    if (b.make) parts.push(b.make);
    if (b.model) parts.push(b.model);
    if (b.plate) parts.push("plate: " + b.plate);
    return "BOLO " + b.id + ": " + parts.join(" ") + " (" + b.description + ")";
  }).join("\n");

  const allMatches: BoloScanResult["matches"] = [];

  for (const cam of cameras) {
    try {
      const prompt = `BOLO SCAN - Camera: "${cam.name}"\n\nTargets to find:\n${boloDescriptions}\n\nInstructions:\n- Only report if you can CLEARLY see the described vehicle/person\n- bbox: tightest box around the vehicle body only — NOT the whole image\n- cx, cy: the EXACT CENTER of the vehicle in the image (e.g. center of the car roof/hood), as percentages from top-left. This must be precise.\n- confidence >= 0.75 required to report\n- Return empty if unsure or no match\n\nReturn ONLY JSON:\n{"matches":[{"boloId":"exact_id","confidence":0.9,"details":"what you see","bbox":[ymin,xmin,ymax,xmax],"cx":45.2,"cy":61.8}]}\nAll values 0-100 (percentages). Empty: {"matches":[]}`;

      const response = await withRetry(() => groqClient.chat.completions.create({
        model: GROQ_MODEL_VISION,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: cam.imageUrl } },
          ],
        }],
        max_tokens: 256,
      }));

      const text = response.choices[0]?.message?.content ?? "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.matches && parsed.matches.length > 0) {
          for (const m of parsed.matches) {
            const bbox: [number,number,number,number] | undefined =
              Array.isArray(m.bbox) && m.bbox.length === 4 ? m.bbox : undefined;
            // Derive cx/cy from bbox center if not explicitly provided
            const cx = typeof m.cx === 'number' ? m.cx
              : bbox ? (bbox[1] + bbox[3]) / 2 : undefined;
            const cy = typeof m.cy === 'number' ? m.cy
              : bbox ? (bbox[0] + bbox[2]) / 2 : undefined;
            allMatches.push({
              cameraName: cam.name,
              boloId: m.boloId,
              confidence: m.confidence || 0.5,
              details: m.details || "Visual match",
              bbox,
              cx,
              cy,
            });
          }
        }
      }
    } catch (e: any) {
      console.warn(`[BOLO] ${cam.name} scan failed:`, e?.message || e);
    }
  }

  return { matches: allMatches };
}

export async function transcribeScanner(
  audioBase64: string,
  mimeType: string = "audio/mp3"
): Promise<ScannerTranscript> {
  await waitForGeminiSlot();
  const ai = getGeminiClient();

  const prompt = `You are a police/fire scanner transcription analyst for San Francisco, CA. Transcribe this radio audio and extract ALL incidents, dispatches, and calls for service.

IMPORTANT: Police/fire radio uses codes and abbreviations. Common ones:
- "10-50" = vehicle accident, "10-52" = ambulance needed, "10-31" = crime in progress
- "Code 3" = emergency/lights and sirens, "Code 2" = urgent
- "415" = disturbance, "211" = robbery, "459" = burglary, "242" = battery
- "H&R" = hit and run, "DUI" = drunk driving, "TC" = traffic collision
- Addresses like "1661 15th" means "1661 15th Street, San Francisco"

For locations, ALWAYS format as a San Francisco intersection or street name:
- "15th and Mission" not "1500 block"
- "Market Street" not "market"
- Include cross streets when mentioned: "Valencia and 16th"

Return ONLY valid JSON:
{
  "text": "full transcription of what was said",
  "incidents": [{"type": "accident"|"fire"|"medical"|"police"|"hazard"|"congestion"|"other", "location": "SF street/intersection", "description": "brief description of the dispatch/incident"}]
}

Extract an incident for EVERY dispatch call, unit assignment, or event mentioned - even routine ones like traffic stops or welfare checks. If a location is mentioned, always include it. If no clear speech, return empty arrays.`;

  try {
    const response = await withRetry(() => ai.models.generateContent({
      model: MODEL_SCANNER,
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
          ],
        },
      ],
    }));

    const text = response.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { id: `scan_${Date.now()}`, text: "", incidents: [], timestamp: new Date().toISOString() };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      id: `scan_${Date.now()}`,
      text: parsed.text || "",
      incidents: parsed.incidents || [],
      timestamp: new Date().toISOString(),
    };
  } catch (e) {
    console.error("Gemini audio error:", e);
    return { id: `scan_${Date.now()}`, text: "", incidents: [], timestamp: new Date().toISOString() };
  }
}
