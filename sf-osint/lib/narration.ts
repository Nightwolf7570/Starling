import { GoogleGenAI } from "@google/genai";
import { store } from "./store";
import { sseBroker } from "./sse";
import { Hypothesis, ScannerTranscript } from "./types";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GOOGLE_API_KEY not set");
    client = new GoogleGenAI({ apiKey: key });
  }
  return client;
}

interface Snapshot {
  hypotheses: Map<string, { state: string; severity: string; confidence: number }>;
  transcriptCount: number;
}

let previousSnapshot: Snapshot | null = null;
let isGenerating = false;
let accumulatedChanges: string[] = [];
const NARRATION_INTERVAL = 60000; // 60s between narrations
const MIN_CHANGES_TO_NARRATE = 2; // need at least 2 changes to trigger

function takeSnapshot(): Snapshot {
  const hypotheses = new Map<string, { state: string; severity: string; confidence: number }>();
  for (const [id, h] of store.hypotheses) {
    hypotheses.set(id, { state: h.state, severity: h.severity, confidence: h.confidence });
  }
  return {
    hypotheses,
    transcriptCount: store.transcripts.length,
  };
}

function computeDiff(prev: Snapshot, curr: Snapshot): string[] {
  const changes: string[] = [];

  // New hypotheses — only track medium+ severity
  for (const [id, h] of curr.hypotheses) {
    if (!prev.hypotheses.has(id)) {
      const hyp = store.hypotheses.get(id);
      if (hyp && hyp.severity !== "low") {
        changes.push(`NEW INCIDENT: ${hyp.type} at ${hyp.locationLabel} — ${hyp.description} (severity: ${hyp.severity}, confidence: ${(hyp.confidence * 100).toFixed(0)}%)`);
      }
    }
  }

  // Changed hypotheses — only severity escalations and major confidence shifts
  for (const [id, h] of curr.hypotheses) {
    const old = prev.hypotheses.get(id);
    if (!old) continue;
    const hyp = store.hypotheses.get(id);
    if (!hyp) continue;

    if (old.state !== h.state && (h.state === "active" || h.state === "cleared")) {
      changes.push(`STATUS CHANGE: ${hyp.type} at ${hyp.locationLabel} — ${old.state} → ${h.state}`);
    } else if (old.severity !== h.severity) {
      changes.push(`SEVERITY CHANGE: ${hyp.type} at ${hyp.locationLabel} — ${old.severity} → ${h.severity}`);
    } else if (Math.abs(old.confidence - h.confidence) > 0.25) {
      changes.push(`CONFIDENCE SHIFT: ${hyp.type} at ${hyp.locationLabel} — ${(old.confidence * 100).toFixed(0)}% → ${(h.confidence * 100).toFixed(0)}%`);
    }
  }

  // Cleared hypotheses
  for (const [id] of prev.hypotheses) {
    if (!curr.hypotheses.has(id)) {
      changes.push(`CLEARED: incident ${id} no longer active`);
    }
  }

  return changes;
}

function pcmToWav(pcmData: Buffer, sampleRate: number = 24000, numChannels: number = 1, bitsPerSample: number = 16): Buffer {
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmData.length;
  const headerSize = 44;
  const buffer = Buffer.alloc(headerSize + dataSize);

  // RIFF header
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);

  // fmt chunk
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);

  // data chunk
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  pcmData.copy(buffer, 44);

  return buffer;
}

// Called frequently (every 20s) just to accumulate diffs
function collectChanges() {
  const currentSnapshot = takeSnapshot();
  if (!previousSnapshot) {
    previousSnapshot = currentSnapshot;
    return;
  }
  const changes = computeDiff(previousSnapshot, currentSnapshot);
  previousSnapshot = currentSnapshot;
  if (changes.length > 0) {
    accumulatedChanges.push(...changes);
    console.log(`[Narration] Collected ${changes.length} change(s), total queued: ${accumulatedChanges.length}`);
  }
}

async function generateNarration(): Promise<void> {
  if (isGenerating) return;

  collectChanges();

  if (accumulatedChanges.length < MIN_CHANGES_TO_NARRATE) {
    if (accumulatedChanges.length > 0) {
      console.log("[Narration] Only " + accumulatedChanges.length + " change(s) queued, waiting for more");
    } else {
      console.log("[Narration] No changes queued, skipping");
    }
    return;
  }

  isGenerating = true;
  const diff = accumulatedChanges.join("\n");
  accumulatedChanges = [];
  console.log("[Narration] Generating briefing for batched changes...");

  let narrationText = "";

  try {
    const ai = getClient();
    const activeHyps = store.getActiveHypotheses();
    const situationContext = activeHyps.length > 0
      ? "Current active incidents: " + activeHyps.map(function(h) { return h.type + " at " + h.locationLabel + " (" + h.severity + ")"; }).join("; ")
      : "No active incidents on the board.";

    const textResponse = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "You are a SIGINT intelligence analyst delivering a spoken briefing in a fusion center war room. You are monitoring San Francisco in real-time.\n\nYour tone: authoritative, concise, measured. Like a seasoned CIA analyst briefing the watch floor.\n\nCurrent situation:\n" + situationContext + "\n\nChanges since last update:\n" + diff + "\n\nDeliver a 2-4 sentence spoken briefing about these changes. Be specific about locations and incident types. Use analyst terminology (e.g., \"we're tracking\", \"new contact\", \"confidence elevated\", \"downgrading threat assessment\").\n\nIf nothing is genuinely noteworthy, respond with exactly: SILENT",
            },
          ],
        },
      ],
    });

    narrationText = (textResponse.text ?? "").trim();
  } catch (error) {
    console.error("[Narration] Text generation error:", error);
    isGenerating = false;
    return;
  }

  if (narrationText === "SILENT" || !narrationText) {
    console.log("[Narration] Analyst says SILENT, skipping audio");
    isGenerating = false;
    return;
  }

  console.log("[Narration] Text:", narrationText);

  try {
    const ai = getClient();
    const ttsResponse = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [
        {
          parts: [
            {
              text: "Say in an authoritative, calm intelligence analyst tone: " + narrationText,
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Orus" },
          },
        },
      },
    });

    const audioPart = ttsResponse.candidates?.[0]?.content?.parts?.[0];
    if (audioPart && "inlineData" in audioPart && audioPart.inlineData && audioPart.inlineData.data) {
      const pcmBuffer = Buffer.from(audioPart.inlineData.data, "base64");
      const wavBuffer = pcmToWav(pcmBuffer);
      const wavBase64 = wavBuffer.toString("base64");
      sseBroker.broadcast("narration", {
        text: narrationText,
        audio: wavBase64,
        timestamp: new Date().toISOString(),
      });
      console.log("[Narration] Broadcast narration with audio");
    } else {
      sseBroker.broadcast("narration", {
        text: narrationText,
        audio: null,
        timestamp: new Date().toISOString(),
      });
      console.log("[Narration] Broadcast narration (text only, no audio data)");
    }
  } catch (ttsError) {
    console.error("[Narration] TTS error, sending text only:", ttsError);
    sseBroker.broadcast("narration", {
      text: narrationText,
      audio: null,
      timestamp: new Date().toISOString(),
    });
  } finally {
    isGenerating = false;
  }
}

let narrationIntervals: ReturnType<typeof setInterval>[] = [];
let narrationTimeout: ReturnType<typeof setTimeout> | null = null;

export function startNarrationLoop() {
  if (!process.env.GEMINI_API_KEY) {
    console.log("[Narration] No GOOGLE_API_KEY — narration disabled");
    return;
  }

  // Prevent duplicate loops
  if (narrationIntervals.length > 0) return;

  console.log("[Narration] Starting narration loop (collect every 20s, narrate every 60s)");

  // Take initial snapshot after 5s (let engine populate)
  narrationTimeout = setTimeout(() => {
    previousSnapshot = takeSnapshot();
    console.log("[Narration] Initial snapshot taken");
  }, 5000);

  // Collect diffs every 20s
  narrationIntervals.push(setInterval(() => collectChanges(), 20000));

  // Attempt narration every 60s (only fires if enough changes accumulated)
  narrationIntervals.push(setInterval(() => generateNarration(), NARRATION_INTERVAL));
}

export function stopNarrationLoop() {
  for (const iv of narrationIntervals) clearInterval(iv);
  narrationIntervals = [];
  if (narrationTimeout) {
    clearTimeout(narrationTimeout);
    narrationTimeout = null;
  }
  accumulatedChanges = [];
  previousSnapshot = null;
  console.log("[Narration] Stopped");
}
