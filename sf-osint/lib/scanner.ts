import { transcribeScanner } from "./gemini";
import { geocodeLocation } from "./geocoder";
import { addEvidence } from "./hypothesis";
import { store } from "./store";
import { sseBroker } from "./sse";
import { Evidence, ScannerTranscript, BoloSighting } from "./types";
import { startAudioStream, SF_FEEDS, AudioChunk } from "./openmhz";

// ── Configuration ──
const DEFAULT_FEEDS = Object.values(SF_FEEDS).map(f => f.id).join(",");
const FEED_IDS = (process.env.SCANNER_FEED_IDS || DEFAULT_FEEDS).split(",").map(s => s.trim()).filter(Boolean);
const CHUNK_SECS = parseInt(process.env.SCANNER_CHUNK_SECS || "30", 10);

let scannerStopFns: (() => void)[] = [];
let isProcessing = false;
let chunkQueue: AudioChunk[] = [];

// ── Process transcript (shared by live and fallback) ──

async function processTranscript(transcript: ScannerTranscript) {
  // Store and broadcast
  store.transcripts.push(transcript);
  if (store.transcripts.length > 100) store.transcripts.shift();
  sseBroker.broadcast("scanner:transcript", transcript);

  let alertsCreated = 0;

  // Geocode and create evidence for each incident
  for (const incident of transcript.incidents) {
    if (!incident.location) {
      console.log(`[Scanner] Skipping incident without location: "${incident.description}"`);
      continue;
    }
    const coords = await geocodeLocation(incident.location);
    if (!coords) {
      console.log(`[Scanner] Geocode failed for "${incident.location}" — skipping`);
      continue;
    }

    const evidence: Evidence = {
      source: "scanner",
      sourceId: transcript.id,
      timestamp: transcript.timestamp,
      weight: 0.7,
      rawData: { text: transcript.text, location: incident.location },
      summary: incident.description,
    };

    addEvidence(
      incident.type,
      coords.lat,
      coords.lng,
      incident.location,
      incident.description,
      evidence
    );
    alertsCreated++;
  }

  // ── Check transcript text against active BOLOs ──
  const activeBolos = store.getActiveBolos();
  if (activeBolos.length > 0 && transcript.text) {
    const textLower = transcript.text.toLowerCase();

    for (const bolo of activeBolos) {
      let matchScore = 0;
      const matchDetails: string[] = [];

      // Check plate (strongest signal)
      if (bolo.plate && textLower.includes(bolo.plate.toLowerCase())) {
        matchScore += 0.6;
        matchDetails.push(`plate "${bolo.plate}"`);
      }
      // Check color
      if (bolo.color && textLower.includes(bolo.color.toLowerCase())) {
        matchScore += 0.2;
        matchDetails.push(bolo.color);
      }
      // Check make
      if (bolo.make && textLower.includes(bolo.make.toLowerCase())) {
        matchScore += 0.2;
        matchDetails.push(bolo.make);
      }
      // Check model
      if (bolo.model && textLower.includes(bolo.model.toLowerCase())) {
        matchScore += 0.15;
        matchDetails.push(bolo.model);
      }
      // Check description keywords (weaker signal)
      if (matchScore === 0) {
        const descWords = bolo.description.toLowerCase().split(/\s+/).filter(w => w.length > 3);
        const hits = descWords.filter(w => textLower.includes(w));
        if (hits.length >= 2) {
          matchScore += 0.15 * Math.min(hits.length, 3);
          matchDetails.push(`keywords: ${hits.join(", ")}`);
        }
      }

      if (matchScore >= 0.3) {
        // Find best location from transcript incidents
        let sightingLat = 37.7749;
        let sightingLng = -122.4194;
        let sightingLocation = "Unknown (radio mention)";

        for (const inc of transcript.incidents) {
          if (inc.location) {
            const coords = await geocodeLocation(inc.location);
            if (coords) {
              sightingLat = coords.lat;
              sightingLng = coords.lng;
              sightingLocation = inc.location;
              break;
            }
          }
        }

        const sighting: BoloSighting = {
          id: "sight_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          boloId: bolo.id,
          source: "scanner",
          sourceId: transcript.id,
          location: sightingLocation,
          lat: sightingLat,
          lng: sightingLng,
          timestamp: new Date().toISOString(),
          confidence: Math.min(matchScore, 1.0),
          details: `Scanner radio mention matching ${matchDetails.join(", ")}`,
        };

        bolo.sightings.push(sighting);
        bolo.status = "sighted";
        bolo.lastKnownLocation = sightingLocation;
        store.bolos.set(bolo.id, bolo);
        sseBroker.broadcast("bolo:sighting", { bolo, sighting });
        console.log(`[BOLO] Scanner sighting! "${bolo.description}" — matched: ${matchDetails.join(", ")} (confidence: ${matchScore.toFixed(2)})`);
      }
    }
  }

  console.log(
    `[Scanner] "${transcript.text.slice(0, 80)}..." incidents=${transcript.incidents.length} alerts=${alertsCreated}`
  );
}

// ── Process live audio chunk through Gemini ──

async function processChunk(chunk: AudioChunk) {
  try {
    const transcript = await transcribeScanner(chunk.base64, chunk.mimeType);
    transcript.timestamp = chunk.timestamp;

    // Skip empty/noise-only
    if (!transcript.text && transcript.incidents.length === 0) {
      console.log("[Scanner] No speech detected in chunk");
      return;
    }

    await processTranscript(transcript);
  } catch (e: any) {
    if (e.message?.includes("429") || e.message?.includes("quota")) {
      console.warn("[Scanner] Gemini rate limited, will retry next chunk");
    } else {
      console.error("[Scanner] Error processing chunk:", e.message || e);
    }
  }
}

async function drainQueue() {
  if (isProcessing) return;
  isProcessing = true;

  while (chunkQueue.length > 0) {
    const chunk = chunkQueue.shift()!;
    await processChunk(chunk);
  }

  isProcessing = false;
}

function enqueueChunk(chunk: AudioChunk) {
  if (chunkQueue.length >= 5) {
    chunkQueue.shift();
    console.log("[Scanner] Queue full, dropping oldest chunk");
  }
  chunkQueue.push(chunk);
  drainQueue();
}

// ── Public API ──

export function startScannerSimulation() {
  if (scannerStopFns.length > 0) return;

  const feedNameMap = new Map<string, string>();
  for (const [, info] of Object.entries(SF_FEEDS)) {
    feedNameMap.set(info.id, info.name);
  }

  store.feedStatus.scanner = "live";

  if (process.env.GEMINI_API_KEY) {
    console.log(`[Scanner] Starting live scanner with ${FEED_IDS.length} feed(s): ${FEED_IDS.map(id => feedNameMap.get(id) || id).join(", ")}`);
    console.log(`[Scanner] Chunk duration: ${CHUNK_SECS}s`);

    for (const feedId of FEED_IDS) {
      const feedName = feedNameMap.get(feedId) || `Feed ${feedId}`;
      const { stop } = startAudioStream(
        feedId,
        CHUNK_SECS,
        (chunk) => {
          console.log(`[Scanner] Got ${chunk.durationSecs}s chunk from ${feedName}`);
          enqueueChunk(chunk);
        },
        (err) => {
          console.error(`[Scanner] Stream error (${feedName}):`, err);
        }
      );
      scannerStopFns.push(stop);
    }
  } else {
    console.log("[Scanner] No GEMINI_API_KEY — scanner requires API key for transcription");
    store.feedStatus.scanner = "offline";
  }
}

export function stopScanner() {
  for (const stop of scannerStopFns) stop();
  scannerStopFns = [];
  store.feedStatus.scanner = "offline";
}
