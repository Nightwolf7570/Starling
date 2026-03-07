import { transcribeScanner } from "./gemini";
import { geocodeLocation } from "./geocoder";
import { addEvidence } from "./hypothesis";
import { store } from "./store";
import { sseBroker } from "./sse";
import { Evidence } from "./types";

// Pre-recorded scanner audio simulation for demo
// In production, this would capture from OpenMHz streams
const SIMULATED_TRANSCRIPTS = [
  { text: "Unit 3-Adam responding to a 10-50 at Market and 5th, vehicle collision, one lane blocked", incidents: [{ type: "accident" as const, location: "Market and 5th", description: "Vehicle collision, one lane blocked" }] },
  { text: "Engine 13, structure fire reported at 450 Hayes Street, smoke visible from street", incidents: [{ type: "fire" as const, location: "Hayes Street", description: "Structure fire, smoke visible" }] },
  { text: "All units, traffic backup on US-101 northbound near Cesar Chavez, debris in roadway", incidents: [{ type: "hazard" as const, location: "US-101 Cesar Chavez", description: "Debris in roadway causing backup" }] },
  { text: "3-Baker-12, 10-52, ambulance needed at Civic Center BART, person down on platform", incidents: [{ type: "medical" as const, location: "Civic Center", description: "Medical emergency, person down" }] },
  { text: "Heavy congestion on Van Ness approaching Lombard, signal out at intersection", incidents: [{ type: "congestion" as const, location: "Van Ness and Lombard", description: "Signal malfunction causing congestion" }] },
  { text: "Unit 4-Charlie, 10-31 in progress at Mission and 16th, suspect fleeing northbound", incidents: [{ type: "police" as const, location: "Mission and 16th", description: "Crime in progress" }] },
  { text: "Copy dispatch, road closure on Embarcadero between Howard and Folsom for emergency water main repair", incidents: [{ type: "road_closure" as const, location: "Embarcadero", description: "Emergency water main repair, road closed" }] },
  { text: "No incidents reported at this time, all units normal patrol", incidents: [] },
];

let simIndex = 0;
let scannerInterval: ReturnType<typeof setInterval> | null = null;

async function processTranscript(text: string, incidents: typeof SIMULATED_TRANSCRIPTS[0]["incidents"]) {
  const transcript = {
    id: `scan_${Date.now()}`,
    text,
    incidents,
    timestamp: new Date().toISOString(),
  };

  store.transcripts.push(transcript);
  if (store.transcripts.length > 100) store.transcripts.shift();
  sseBroker.broadcast("scanner:transcript", transcript);

  for (const incident of incidents) {
    if (!incident.location) continue;
    const coords = await geocodeLocation(incident.location);
    if (!coords) continue;

    const evidence: Evidence = {
      source: "scanner",
      sourceId: transcript.id,
      timestamp: transcript.timestamp,
      weight: 0.7,
      rawData: { text, location: incident.location },
      summary: incident.description,
    };

    addEvidence(incident.type, coords.lat, coords.lng, incident.location, incident.description, evidence);
  }
}

export function startScannerSimulation() {
  if (scannerInterval) return;
  store.feedStatus.scanner = "replay";

  scannerInterval = setInterval(() => {
    const entry = SIMULATED_TRANSCRIPTS[simIndex % SIMULATED_TRANSCRIPTS.length];
    simIndex++;
    processTranscript(entry.text, entry.incidents);
  }, 20000); // Every 20 seconds

  // Fire first one immediately
  const first = SIMULATED_TRANSCRIPTS[0];
  simIndex = 1;
  processTranscript(first.text, first.incidents);
}

export function stopScanner() {
  if (scannerInterval) {
    clearInterval(scannerInterval);
    scannerInterval = null;
  }
  store.feedStatus.scanner = "offline";
}
