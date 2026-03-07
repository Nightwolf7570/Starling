import { GoogleGenAI } from "@google/genai";
import { CameraAnalysis, ScannerTranscript } from "./types";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY not set");
    client = new GoogleGenAI({ apiKey: key });
  }
  return client;
}

export async function analyzeCamera(
  imageBase64: string,
  cameraName: string
): Promise<CameraAnalysis> {
  const ai = getClient();

  const prompt = `You are an AI traffic camera analyst. Analyze this traffic camera image from "${cameraName}" in San Francisco.

Return ONLY valid JSON with this exact structure:
{
  "hasIncident": boolean,
  "incidents": [{"type": "accident"|"congestion"|"construction"|"fire"|"hazard"|"road_closure"|"other", "description": "brief description", "severity": "low"|"medium"|"high"|"critical"}],
  "trafficDensity": "empty"|"light"|"moderate"|"heavy"|"gridlock",
  "weather": "clear"|"foggy"|"rainy"|"cloudy"
}

Be concise. Only report incidents you can clearly see.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: imageBase64,
              },
            },
          ],
        },
      ],
    });

    const text = response.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { hasIncident: false, incidents: [], trafficDensity: "moderate", timestamp: new Date().toISOString() };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    return { ...parsed, timestamp: new Date().toISOString() };
  } catch (e) {
    console.error("Gemini vision error:", e);
    return { hasIncident: false, incidents: [], trafficDensity: "moderate", timestamp: new Date().toISOString() };
  }
}

export async function transcribeScanner(
  audioBase64: string,
  mimeType: string = "audio/mp3"
): Promise<ScannerTranscript> {
  const ai = getClient();

  const prompt = `You are a police/fire scanner transcription analyst for San Francisco. Transcribe this audio and extract any incidents mentioned.

Return ONLY valid JSON:
{
  "text": "full transcription",
  "incidents": [{"type": "accident"|"fire"|"medical"|"police"|"hazard"|"other", "location": "street or intersection if mentioned", "description": "brief description"}]
}

If no clear speech or incidents, return empty incidents array.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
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
    });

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
