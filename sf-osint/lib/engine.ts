import { poll511, pollDataSF } from "./feeds";
import { loadCameras, getCameras, fetchCameraImage, getHDCamerasFirst, getWorkingCameras } from "./cameras";
import { analyzeCamera, batchBoloScan } from "./gemini";
import { addEvidence } from "./hypothesis";
import { runDecayCycle } from "./hypothesis";
import { startScannerSimulation, stopScanner } from "./scanner";
import { initializeRoads, updateTrafficFromIncidents } from "./traffic-sim";
import { startNarrationLoop, stopNarrationLoop } from "./narration";
import { store, FeatureFlags } from "./store";
import { sseBroker } from "./sse";
import { Evidence, CameraInfo, BoloSighting } from "./types";
import fs from "fs";
import path from "path";

const globalForEngine = globalThis as unknown as {
  __engineStarted?: boolean;
  __intervals: Record<string, ReturnType<typeof setInterval> | ReturnType<typeof setTimeout> | null>;
  __cameraLoopRunning?: boolean;
  __cameraLoopStopped?: boolean;
};

if (!globalForEngine.__intervals) {
  globalForEngine.__intervals = {};
}

export function startEngine() {
  if (globalForEngine.__engineStarted) return;
  globalForEngine.__engineStarted = true;
  console.log("[Engine] Starting SF OSINT Fusion Center (core only)...");

  // Initialize road segments
  initializeRoads();

  // Load cameras from Caltrans API (async), then populate store
  loadCameras().then((cams) => {
    for (const cam of cams) {
      store.cameras.set(cam.id, { ...cam });
    }
    store.updateFeedStatus();
    console.log(`[Engine] Loaded ${cams.length} cameras into store`);
  });

  // Also populate store with fallback cameras immediately so UI isn't empty
  for (const cam of getCameras()) {
    store.cameras.set(cam.id, { ...cam });
  }
  store.updateFeedStatus();

  // Decay cycle always runs (core to hypothesis management)
  setInterval(() => {
    runDecayCycle();
    updateTrafficFromIncidents();
  }, 30000);

  // Initial traffic update after 5s
  setTimeout(() => updateTrafficFromIncidents(), 5000);

  // BOLO scan always runs (independent of feature toggles)
  startBoloScanLoop();

  console.log("[Engine] Core started — features await user activation");
}

// ── Feature toggle API ──

export function toggleFeature(feature: keyof FeatureFlags, enabled: boolean) {
  const was = store.features[feature];
  store.features[feature] = enabled;

  if (enabled && !was) {
    startFeature(feature);
  } else if (!enabled && was) {
    stopFeature(feature);
  }

  console.log(`[Engine] Feature "${feature}" ${enabled ? "ENABLED" : "DISABLED"}`);
}

function startFeature(feature: keyof FeatureFlags) {
  switch (feature) {
    case "scanner":
      startScannerSimulation();
      break;

    case "cameras":
      startCameraLoop();
      break;

    case "feed511":
      poll511();
      globalForEngine.__intervals.feed511 = setInterval(() => {
        if (store.features.feed511) poll511();
      }, 60000);
      break;

    case "feedDataSF":
      pollDataSF();
      globalForEngine.__intervals.feedDataSF = setInterval(() => {
        if (store.features.feedDataSF) pollDataSF();
      }, 60000);
      break;

    case "narration":
      startNarrationLoop();
      break;
  }
}

function stopFeature(feature: keyof FeatureFlags) {
  switch (feature) {
    case "scanner":
      stopScanner();
      break;

    case "cameras":
      globalForEngine.__cameraLoopStopped = true;
      globalForEngine.__cameraLoopRunning = false;
      if (globalForEngine.__intervals.cameraTimeout) {
        clearTimeout(globalForEngine.__intervals.cameraTimeout as ReturnType<typeof setTimeout>);
        globalForEngine.__intervals.cameraTimeout = null;
      }
      // Note: BOLO scan loop continues independently even when cameras feature is off
      break;

    case "feed511":
      if (globalForEngine.__intervals.feed511) {
        clearInterval(globalForEngine.__intervals.feed511 as ReturnType<typeof setInterval>);
        globalForEngine.__intervals.feed511 = null;
      }
      store.feedStatus.fiveEleven = "error";
      break;

    case "feedDataSF":
      if (globalForEngine.__intervals.feedDataSF) {
        clearInterval(globalForEngine.__intervals.feedDataSF as ReturnType<typeof setInterval>);
        globalForEngine.__intervals.feedDataSF = null;
      }
      break;

    case "narration":
      stopNarrationLoop();
      break;
  }
}

export function getFeatures(): FeatureFlags {
  return { ...store.features };
}

// ── Priority camera scheduler ──

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3959;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const NEAR_INCIDENT_MILES = 0.5;
const PRIORITY_INTERVAL = 60000;   // 1 min when active incidents
const NORMAL_INTERVAL = 120000;    // 2 min normally — conserve quota

function scoreCam(cam: CameraInfo): number {
  let score = 0;
  const storedCam = store.cameras.get(cam.id);

  if (storedCam?.lastFetched) {
    const ageMin = (Date.now() - new Date(storedCam.lastFetched).getTime()) / 60000;
    score += Math.min(ageMin / 5, 3);
  } else {
    score += 5;
  }

  for (const hyp of store.hypotheses.values()) {
    if (hyp.state === "cleared") continue;
    const dist = haversine(cam.lat, cam.lng, hyp.lat, hyp.lng);
    if (dist < NEAR_INCIDENT_MILES) {
      const severityBoost = hyp.severity === "critical" ? 10 : hyp.severity === "high" ? 7 : hyp.severity === "medium" ? 4 : 2;
      const distBoost = (NEAR_INCIDENT_MILES - dist) / NEAR_INCIDENT_MILES;
      score += severityBoost * distBoost;
    }
  }

  if (storedCam?.lastAnalysis?.hasIncident) {
    score += 4;
  }

  return score;
}

function pickNextCamera(exclude: Set<string>): CameraInfo {
  const allCams = getCameras();
  let best: CameraInfo = allCams[0];
  let bestScore = -1;

  for (const cam of allCams) {
    if (exclude.has(cam.id)) continue;
    const s = scoreCam(cam);
    if (s > bestScore) {
      bestScore = s;
      best = cam;
    }
  }
  return best;
}

async function processCamera(cam: CameraInfo) {
  try {
    const base64 = await fetchCameraImage(cam);
    if (!base64) return;

    const storedCam = store.cameras.get(cam.id);
    if (storedCam) {
      storedCam.lastFetched = new Date().toISOString();
      store.cameras.set(cam.id, storedCam);
    }

    const activeBolos = store.getActiveBolos();
    console.log("[Camera] " + cam.name + " processing with " + activeBolos.length + " active BOLOs: " + activeBolos.map(b => b.id).join(", "));
    const analysis = await analyzeCamera(base64, cam.name, activeBolos.length > 0 ? activeBolos : undefined);

    if (storedCam) {
      storedCam.lastAnalysis = analysis;
      store.cameras.set(cam.id, storedCam);
    }

    analysis.incidents = (analysis.incidents || []).filter((inc) => {
      const desc = (inc.description || "").toLowerCase();
      return !desc.includes("temporarily unavailable") &&
             !desc.includes("feed unavailable") &&
             !desc.includes("no feed") &&
             !desc.includes("camera offline") &&
             !desc.includes("no image") &&
             !desc.includes("unavailable");
    });
    if (analysis.incidents.length === 0) analysis.hasIncident = false;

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
        addEvidence(incident.type, cam.lat, cam.lng, cam.name, incident.description, evidence);
      }
    }

    const rawAnalysis = analysis as any;
    if (rawAnalysis.boloMatches && rawAnalysis.boloMatches.length > 0) {
      for (const match of rawAnalysis.boloMatches) {
        const bolo = store.bolos.get(match.boloId);
        if (bolo && bolo.status !== "cleared") {
          // Use direct Caltrans URL for proof image
          let proofUrl = cam.imageUrl;
          if (match.bbox && match.bbox.length === 4) {
            const [ymin, xmin, ymax, xmax] = match.bbox;
            proofUrl = `/api/proof?url=${encodeURIComponent(cam.imageUrl)}&bbox=${ymin},${xmin},${ymax},${xmax}`;
          }

          const sighting: BoloSighting = {
            id: "sight_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
            boloId: bolo.id,
            source: "camera",
            sourceId: cam.id,
            location: cam.name,
            lat: cam.lat,
            lng: cam.lng,
            timestamp: new Date().toISOString(),
            confidence: match.confidence || 0.5,
            details: match.details || "Visual match on camera",
            proofImageUrl: proofUrl,
          };
          bolo.sightings.push(sighting);
          bolo.status = "sighted";
          bolo.lastKnownLocation = cam.name;
          store.bolos.set(bolo.id, bolo);
          sseBroker.broadcast("bolo:sighting", { bolo, sighting });
          console.log("[BOLO] Sighting! " + bolo.description + " at " + cam.name + " (confidence: " + match.confidence + ")");
        }
      }
    }

    updateRoadDensityFromCamera(cam, analysis.trafficDensity);
    console.log("[Camera] " + cam.name + ": density=" + analysis.trafficDensity + " incidents=" + analysis.incidents.length + " boloMatches=" + (rawAnalysis.boloMatches?.length || 0));
  } catch (e) {
    console.error(`[Camera] Error processing ${cam.name}:`, e);
  }
  store.updateFeedStatus();
}

async function startCameraLoop() {
  if (!process.env.GEMINI_API_KEY) {
    console.log("[Camera] No GOOGLE_API_KEY — camera analysis disabled");
    return;
  }

  if (globalForEngine.__cameraLoopRunning) return;
  globalForEngine.__cameraLoopRunning = true;
  globalForEngine.__cameraLoopStopped = false;

  const recentlyProcessed = new Set<string>();
  const BATCH_SIZE = 2; // Keep low to conserve API quota for BOLO scans

  const tick = async () => {
    if (globalForEngine.__cameraLoopStopped || !store.features.cameras) {
      globalForEngine.__cameraLoopRunning = false;
      return;
    }

    const batch: CameraInfo[] = [];
    const tickExclude = new Set(recentlyProcessed);
    for (let i = 0; i < BATCH_SIZE; i++) {
      const cam = pickNextCamera(tickExclude);
      if (batch.some((c) => c.id === cam.id)) break;
      batch.push(cam);
      tickExclude.add(cam.id);
    }

    for (const cam of batch) {
      recentlyProcessed.add(cam.id);
    }

    while (recentlyProcessed.size > 15) {
      const first = recentlyProcessed.values().next().value;
      if (first) recentlyProcessed.delete(first);
      else break;
    }

    await Promise.allSettled(batch.map((cam) => processCamera(cam)));

    if (globalForEngine.__cameraLoopStopped || !store.features.cameras) {
      globalForEngine.__cameraLoopRunning = false;
      return;
    }

    const hasActiveIncidents = Array.from(store.hypotheses.values()).some(
      (h) => h.state !== "cleared" && (h.severity === "critical" || h.severity === "high")
    );
    const nextDelay = hasActiveIncidents ? PRIORITY_INTERVAL : NORMAL_INTERVAL;
    globalForEngine.__intervals.cameraTimeout = setTimeout(tick, nextDelay);
  };

  globalForEngine.__intervals.cameraTimeout = setTimeout(tick, 3000);
}

function updateRoadDensityFromCamera(cam: CameraInfo, density: string) {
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

// ── Dedicated batch BOLO scanner ──
// Runs independently: scans camera URLs directly for maximum speed

let boloScanRunning = false;
let boloScanTimer: ReturnType<typeof setTimeout> | null = null;
let boloScanOffset = 0;

const BOLO_BATCH_SIZE = 15;       // Cameras per cycle
const BOLO_SCAN_INTERVAL = 12000; // 12s between scan cycles

async function runBoloScanBatch() {
  const activeBolos = store.getActiveBolos();
  if (activeBolos.length === 0) return;

  // Use only working cameras (excludes "temporarily unavailable")
  const allCams = getWorkingCameras().filter(c => c.imageUrl);
  if (allCams.length === 0) {
    console.log("[BOLO Scan] No working cameras available");
    return;
  }
  
  const totalCamsPerCycle = Math.min(BOLO_BATCH_SIZE, allCams.length);

  // Pick next N cameras in rotation
  const cycleCams: CameraInfo[] = [];
  for (let i = 0; i < totalCamsPerCycle; i++) {
    cycleCams.push(allCams[(boloScanOffset + i) % allCams.length]);
  }
  boloScanOffset = (boloScanOffset + totalCamsPerCycle) % allCams.length;

  console.log(`[BOLO Scan] Scanning ${totalCamsPerCycle} cameras for ${activeBolos.length} BOLO(s): ${activeBolos.map(b => b.description).join(", ")}`);

  // Scan all cameras in parallel for maximum speed
  const allMatches: Array<{ match: Awaited<ReturnType<typeof batchBoloScan>>["matches"][0]; cam: CameraInfo }> = [];
  const scanResults = await Promise.allSettled(
    cycleCams.map(async (cam) => {
      const result = await batchBoloScan([{ name: cam.name, imageUrl: cam.imageUrl }], activeBolos);
      return { cam, matches: result.matches };
    })
  );
  for (const r of scanResults) {
    if (r.status === "fulfilled") {
      for (const match of r.value.matches) {
        allMatches.push({ match, cam: r.value.cam });
      }
    }
  }

  // Process all matches
  for (const { match, cam: matchCam } of allMatches) {
      // Try exact match first, then fuzzy (AI sometimes returns partial ID)
      let bolo = store.bolos.get(match.boloId);
      if (!bolo) {
        bolo = activeBolos.find(b => b.id.includes(match.boloId) || match.boloId.includes(b.id)) || undefined;
      }
      if (!bolo || bolo.status === "cleared") continue;
      if ((match.confidence || 0) < 0.65) {
        console.log(`[BOLO Scan] Low confidence (${match.confidence}) skipped at ${matchCam.name}`);
        continue;
      }

      const sightingId = "sight_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);

      // Save a frozen screenshot immediately so proof doesn't change as feed updates
      let proofUrl = matchCam.imageUrl;
      try {
        const imgRes = await fetch(matchCam.imageUrl, { signal: AbortSignal.timeout(8000) });
        if (imgRes.ok) {
          const imgBuf = Buffer.from(await imgRes.arrayBuffer());
          const proofsDir = path.join(process.cwd(), "proofs");
          if (!fs.existsSync(proofsDir)) fs.mkdirSync(proofsDir, { recursive: true });
          fs.writeFileSync(path.join(proofsDir, `${sightingId}.jpg`), imgBuf);
          const bboxStr = match.bbox?.length === 4 ? `&bbox=${match.bbox.join(",")}` : "";
          const centerStr = typeof match.cx === 'number' && typeof match.cy === 'number'
            ? `&cx=${match.cx.toFixed(1)}&cy=${match.cy.toFixed(1)}` : "";
          proofUrl = `/api/proof?id=${sightingId}${bboxStr}${centerStr}`;
          console.log(`[BOLO Scan] Screenshot saved: ${sightingId}.jpg`);
        }
      } catch {
        if (match.bbox?.length === 4) {
          const bboxStr = match.bbox.join(",");
          const centerStr = typeof match.cx === 'number' && typeof match.cy === 'number'
            ? `&cx=${match.cx.toFixed(1)}&cy=${match.cy.toFixed(1)}` : "";
          proofUrl = `/api/proof?url=${encodeURIComponent(matchCam.imageUrl)}&bbox=${bboxStr}${centerStr}`;
        }
      }

      const sighting: BoloSighting = {
        id: sightingId,
        boloId: bolo.id,
        source: "camera",
        sourceId: matchCam.id,
        location: matchCam.name,
        lat: matchCam.lat,
        lng: matchCam.lng,
        timestamp: new Date().toISOString(),
        confidence: match.confidence || 0.5,
        details: match.details || "Visual match on camera",
        proofImageUrl: proofUrl,
      };

      bolo.sightings.push(sighting);
      bolo.status = "sighted";
      bolo.lastKnownLocation = matchCam.name;
      store.bolos.set(bolo.id, bolo);
      sseBroker.broadcast("bolo:sighting", { bolo, sighting });
      console.log(`[BOLO Scan] MATCH! "${bolo.description}" at ${matchCam.name} cx=${match.cx?.toFixed(1)} cy=${match.cy?.toFixed(1)} conf=${match.confidence}`);
  }
}

export function startBoloScanLoop() {
  if (boloScanRunning) return;
  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) return;
  boloScanRunning = true;
  boloScanOffset = 0;

  console.log(`[BOLO Scan] Starting scan loop (${getCameras().length} cameras, ${BOLO_BATCH_SIZE} per cycle, ${BOLO_SCAN_INTERVAL/1000}s interval)`);

  const tick = async () => {
    if (!boloScanRunning) return;

    try {
      await runBoloScanBatch();
    } catch (e) {
      console.error("[BOLO Scan] Error:", e);
    }

    if (boloScanRunning) {
      const hasBolos = store.getActiveBolos().length > 0;
      boloScanTimer = setTimeout(tick, hasBolos ? BOLO_SCAN_INTERVAL : 60000);
    }
  };

  // Start immediately when BOLOs are active
  boloScanTimer = setTimeout(tick, 2000);
}

export function stopBoloScanLoop() {
  boloScanRunning = false;
  if (boloScanTimer) {
    clearTimeout(boloScanTimer);
    boloScanTimer = null;
  }
}
