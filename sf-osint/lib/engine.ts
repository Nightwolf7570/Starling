import { poll511, pollDataSF } from "./feeds";
import { SF_CAMERAS, fetchCameraImage } from "./cameras";
import { analyzeCamera } from "./gemini";
import { addEvidence } from "./hypothesis";
import { runDecayCycle } from "./hypothesis";
import { startScannerSimulation } from "./scanner";
import { initializeRoads, updateTrafficFromIncidents } from "./traffic-sim";
import { store } from "./store";
import { Evidence } from "./types";

let started = false;

export function startEngine() {
  if (started) return;
  started = true;
  console.log("[Engine] Starting SF OSINT Fusion Center...");

  // Initialize road segments
  initializeRoads();

  // Initialize cameras in store
  for (const cam of SF_CAMERAS) {
    store.cameras.set(cam.id, { ...cam });
  }
  store.updateFeedStatus();

  // Start scanner simulation
  startScannerSimulation();

  // Poll 511 every 60s
  poll511();
  setInterval(() => poll511(), 60000);

  // Poll DataSF every 2 min
  pollDataSF();
  setInterval(() => pollDataSF(), 120000);

  // Camera analysis loop - cycle through cameras every 30s each
  startCameraLoop();

  // Decay cycle every 30s
  setInterval(() => {
    runDecayCycle();
    updateTrafficFromIncidents();
  }, 30000);

  // Initial traffic update after 5s
  setTimeout(() => updateTrafficFromIncidents(), 5000);

  console.log("[Engine] All loops started");
}

async function startCameraLoop() {
  let camIndex = 0;

  const processCam = async () => {
    if (!process.env.GEMINI_API_KEY) return;

    const cam = SF_CAMERAS[camIndex % SF_CAMERAS.length];
    camIndex++;

    try {
      const base64 = await fetchCameraImage(cam);
      if (!base64) return;

      const storedCam = store.cameras.get(cam.id);
      if (storedCam) {
        storedCam.lastFetched = new Date().toISOString();
        store.cameras.set(cam.id, storedCam);
      }

      const analysis = await analyzeCamera(base64, cam.name);

      if (storedCam) {
        storedCam.lastAnalysis = analysis;
        store.cameras.set(cam.id, storedCam);
      }

      if (analysis.hasIncident && analysis.incidents.length > 0) {
        for (const incident of analysis.incidents) {
          const evidence: Evidence = {
            source: "camera",
            sourceId: cam.id,
            timestamp: analysis.timestamp,
            weight: 0.75,
            rawData: { camera: cam.name, analysis },
            summary: incident.description,
          };

          addEvidence(
            incident.type,
            cam.lat,
            cam.lng,
            cam.name,
            incident.description,
            evidence
          );
        }
      }

      // Update road density from camera observation
      updateRoadDensityFromCamera(cam, analysis.trafficDensity);
    } catch (e) {
      console.error(`[Camera] Error processing ${cam.name}:`, e);
    }

    store.updateFeedStatus();
  };

  // Process one camera every 30s
  setInterval(processCam, 30000);
  // Start first one after 3s
  setTimeout(processCam, 3000);
}

function updateRoadDensityFromCamera(cam: typeof SF_CAMERAS[0], density: string) {
  // Find nearest road to camera and update its density
  for (const [id, road] of store.roads) {
    for (const point of road.polyline) {
      const dLat = Math.abs(point[1] - cam.lat);
      const dLng = Math.abs(point[0] - cam.lng);
      if (dLat < 0.005 && dLng < 0.005) {
        road.density = (density as any) || "moderate";
        store.roads.set(id, road);
        return;
      }
    }
  }
}
