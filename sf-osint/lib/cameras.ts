import { CameraInfo } from "./types";
import { execSync } from "child_process";
import fs from "fs";

// SF Downtown/SoMa bounding box - tighter focus near YC office
const SF_DOWNTOWN_BOUNDS = { minLat: 37.70, maxLat: 37.82, minLng: -122.45, maxLng: -122.38 };

// Wider Bay Area for fallback
const SF_BAY_BOUNDS = { minLat: 37.6, maxLat: 37.86, minLng: -122.55, maxLng: -122.3 };

// YC office location for distance sorting
const YC_OFFICE = { lat: 37.7604, lng: -122.3886 };

// Cameras to exclude (out-of-area, poor quality, or irrelevant)
const BLOCKED_CAMERA_NAMES = new Set([
  "I-80 : SFOBB Sterling Onramp",
  "I-80 : SFOBB at Incline",
  "I-80 : Mid Skyway",
  "I-80 : Sfobb Tow Building",
  "US-101 : 17th Street",
  "US-101 : At Hospital Curve",
  "US-101 : Cesar Chavez",
  "US-101 : N of Lagoon Way",
  "US-101 : South of Bayshore Boulevard",
  "US-101 : On Airport Flyover Structure",
  "US-101 : AT BOWERS VISTA POINT PARKING",
  "US-101 : AT BOWERS VISTA POINT EXIT",
  "US-101 : JNO JCT 380",
  "US-101 : AT JNO SFO IC",
  "US-101 : Just North of I-380",
  "US-101 : San Bruno Avenue",
  "I-280 : Monterey Bl",
  "I-280 : Alemany Bl",
  "I-280 : Just south of Cesar Chavez",
  "I-280 : S of Cesar Chavez",
  "I-280 : S of Cesar Chavez (2)",
  "I-280 : John Daly Bl",
  "I-280 : Serramonte Blvd Northbound Onr",
  "I-280 : Serramonte NB Onramp",
  "SR-1 : Presidio Tunnel",
  "I-380 : West of US-101",
]);

// Cameras known to have higher-res HLS streams (probed 2026-03-11)
const HD_STREAMS = new Set([
  "S101_NOF_84_Woodside_Rd",  // 1280x720
  "W580_Upper_Deck_Pier_47",  // 720x480
  "S101_at_Whipple_Av",       // 720x480
  "N101_at_Spencer_Av",       // 720x480
  "N101_at_Faith_St_POC",     // 720x480
  "W80_at_SAS_Tower",         // 655x480
  "W80_at_Fremont_St_Ofr",    // 640x480
]);

// ── Dynamic camera loading from Caltrans API ──

const CALTRANS_D4_URL = "https://cwwp2.dot.ca.gov/data/d4/cctv/cctvStatusD04.json";

let _cameras: CameraInfo[] | null = null;
let _fetchPromise: Promise<CameraInfo[]> | null = null;

function haversineDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3959; // miles
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat/2) ** 2 + Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) * Math.sin(dLng/2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function parseCaltransCameras(data: any): CameraInfo[] {
  const arr = Array.isArray(data.data || data) ? (data.data || data) : Object.values(data.data || data);
  const cameras: CameraInfo[] = [];

  for (const entry of arr) {
    const cc = entry.cctv;
    if (!cc || cc.inService !== "true") continue;

    const lat = parseFloat(cc.location?.latitude);
    const lng = parseFloat(cc.location?.longitude);
    if (isNaN(lat) || isNaN(lng)) continue;

    // Filter to Bay Area first
    if (lat < SF_BAY_BOUNDS.minLat || lat > SF_BAY_BOUNDS.maxLat || lng < SF_BAY_BOUNDS.minLng || lng > SF_BAY_BOUNDS.maxLng) continue;

    const imgUrl = cc.imageData?.static?.currentImageURL || "";
    const streamUrl = cc.imageData?.streamingVideoURL || "";
    if (!imgUrl) continue;

    const slug = imgUrl.match(/image\/([^/]+)/)?.[1] || "";
    const name = (cc.location?.locationName || "").replace(/^TV\w+ -- /, "");
    const distanceToYC = haversineDistance(lat, lng, YC_OFFICE.lat, YC_OFFICE.lng);

    if (BLOCKED_CAMERA_NAMES.has(name)) continue;

    cameras.push({
      id: slug || `cam_${cc.index}`,
      name,
      lat,
      lng,
      imageUrl: imgUrl,
      streamUrl: streamUrl || undefined,
      distanceToYC,
    } as CameraInfo & { distanceToYC: number });
  }

  // Sort by distance to YC - closest cameras first!
  cameras.sort((a, b) => ((a as any).distanceToYC || 999) - ((b as any).distanceToYC || 999));
  
  console.log(`[Cameras] Sorted ${cameras.length} cameras by distance to YC. Closest: ${cameras[0]?.name} (${(cameras[0] as any)?.distanceToYC?.toFixed(2)} mi)`);

  return cameras;
}

// Track cameras that returned "temporarily unavailable" 
const unavailableCameras = new Set<string>();

/** Check if camera image is valid (not a placeholder) */
async function validateCameraImage(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { 
      method: 'HEAD',
      signal: AbortSignal.timeout(5000) 
    });
    const contentLength = parseInt(res.headers.get('content-length') || '0');
    // Images < 20KB are "temporarily unavailable" placeholders
    return contentLength > 20000;
  } catch {
    return false;
  }
}

async function fetchCaltransCameras(): Promise<CameraInfo[]> {
  try {
    const res = await fetch(CALTRANS_D4_URL, { signal: AbortSignal.timeout(10000) });
    const data = await res.json();
    let cameras = parseCaltransCameras(data);
    
    // Validate cameras in parallel (check first 50 closest cameras)
    console.log(`[Cameras] Validating ${Math.min(cameras.length, 50)} closest cameras...`);
    const validationResults = await Promise.allSettled(
      cameras.slice(0, 50).map(async (cam) => {
        const isValid = await validateCameraImage(cam.imageUrl);
        return { cam, isValid };
      })
    );
    
    const validCameras: CameraInfo[] = [];
    const invalidCount = { count: 0 };
    
    for (const result of validationResults) {
      if (result.status === 'fulfilled') {
        if (result.value.isValid) {
          validCameras.push(result.value.cam);
        } else {
          unavailableCameras.add(result.value.cam.id);
          invalidCount.count++;
        }
      }
    }
    
    // Add remaining cameras (not validated)
    for (const cam of cameras.slice(50)) {
      validCameras.push(cam);
    }
    
    console.log(`[Cameras] ${validCameras.length} valid, ${invalidCount.count} unavailable`);
    
    if (validCameras.length > 0) {
      return validCameras;
    }
  } catch (e) {
    console.warn("[Cameras] Caltrans API fetch failed, using hardcoded fallback:", e);
  }
  return FALLBACK_CAMERAS;
}

/** Get only cameras with working feeds */
export function getWorkingCameras(): CameraInfo[] {
  const all = getCameras();
  return all.filter(cam => !unavailableCameras.has(cam.id) && !BLOCKED_CAMERA_NAMES.has(cam.name));
}

/** Initialize cameras — call once at startup */
export async function loadCameras(): Promise<CameraInfo[]> {
  if (_cameras) return _cameras;
  if (!_fetchPromise) {
    _fetchPromise = fetchCaltransCameras().then((cams) => {
      _cameras = cams;
      return cams;
    });
  }
  return _fetchPromise;
}

/** Get cameras synchronously (returns fallback if not yet loaded) */
export function getCameras(): CameraInfo[] {
  return _cameras || FALLBACK_CAMERAS;
}

// Alias for backward compat (getter to avoid hoisting issue)
export function getSFCameras(): CameraInfo[] { return FALLBACK_CAMERAS; }

// ── Image fetching ──

/**
 * Grab a frame from the HLS video stream via ffmpeg (higher res than JPEG snapshots).
 * Falls back to the low-res JPEG snapshot if ffmpeg fails.
 */
export async function fetchCameraImage(camera: CameraInfo): Promise<string | null> {
  // Try HLS frame capture first (significantly higher resolution)
  if (camera.streamUrl) {
    try {
      const tmpFile = `/tmp/cam_frame_${camera.id}_${Date.now()}.jpg`;
      execSync(
        `ffmpeg -y -i "${camera.streamUrl}" -frames:v 1 -q:v 2 -update 1 "${tmpFile}" 2>/dev/null`,
        { timeout: 12000 }
      );
      if (fs.existsSync(tmpFile)) {
        const buffer = fs.readFileSync(tmpFile);
        fs.unlinkSync(tmpFile);
        if (buffer.length > 1000) {
          return buffer.toString("base64");
        }
      }
    } catch {
      // ffmpeg failed, fall through to JPEG
    }
  }

  // Fallback: low-res JPEG snapshot
  try {
    const response = await fetch(camera.imageUrl, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    return Buffer.from(buffer).toString("base64");
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[Camera] ${camera.id} fetch failed: ${msg}`);
    return null;
  }
}

/** Get cameras sorted by stream resolution (best first) for BOLO scanning */
export function getHDCamerasFirst(): CameraInfo[] {
  const all = getCameras();
  const hd: CameraInfo[] = [];
  const sd: CameraInfo[] = [];
  for (const cam of all) {
    const streamName = cam.streamUrl?.match(/D4\/([^.]+)\.stream/)?.[1];
    if (streamName && HD_STREAMS.has(streamName)) {
      hd.push(cam);
    } else {
      sd.push(cam);
    }
  }
  return [...hd, ...sd];
}

// ── Hardcoded fallback (subset, used if API fails) ──

function cam(id: string, name: string, lat: number, lng: number, slug: string, stream: string): CameraInfo {
  return {
    id, name, lat, lng,
    imageUrl: `https://cwwp2.dot.ca.gov/data/d4/cctv/image/${slug}/${slug}.jpg`,
    streamUrl: `https://wzmedia.dot.ca.gov/D4/${stream}.stream/playlist.m3u8`,
  };
}

const FALLBACK_CAMERAS: CameraInfo[] = [
  // I-80 / Bay Bridge
  cam("tv304i80us101",            "I-80 : US-101",                    37.7703, -122.4055, "tv304i80us101",            "E80_at_JCT_101"),
  cam("tv316i806thstreet",        "I-80 : 6th Street",                37.7770, -122.4035, "tv316i806thstreet",        "E80_at_6th_St"),
  cam("tvd01i80fremont",          "I-80 : Fremont",                   37.7854, -122.3924, "tvd01i80fremont",          "W80_at_Fremont_St_Ofr"),
  cam("tvd32i80baybridgesastowereast", "I-80 : Bay Bridge SAS Tower East", 37.8153, -122.3586, "tvd32i80baybridgesastowereast", "W80_at_SAS_Tower"),
  cam("tvd33i80baybridgesastowerwest", "I-80 : Bay Bridge SAS Tower West", 37.8153, -122.3586, "tvd33i80baybridgesastowerwest", "E80_at_SAS_Tower"),
  // US-101 in SF
  cam("tv301us101atoctaviast",    "US-101 : Octavia St",              37.7715, -122.4232, "tv301us101atoctaviast",    "S101_at_Octavia_St"),
  cam("tv303us101s101atsvannessav", "US-101 : S Van Ness",            37.7700, -122.4198, "tv303us101s101atsvannessav", "S101_at_S_Van_Ness_Av"),
  cam("tv310us101atfaithstpoc",   "US-101 : Faith St POC",            37.7438, -122.4056, "tv310us101atfaithstpoc",   "N101_at_Faith_St_POC"),
  cam("tv313us101at23rdst",       "US-101 : 23rd St",                 37.7546, -122.4026, "tv313us101at23rdst",       "N101_at_23rd_St"),
  cam("tv305us101justnorthofcandlestickpark", "US-101 : N of Candlestick", 37.7107, -122.3953, "tv305us101justnorthofcandlestickpark", "N101_at_Candlestick_Park"),
  cam("tv308us101atalemanybl",    "US-101 : Alemany Bl",              37.7384, -122.4083, "tv308us101atalemanybl",    "S101_at_Alemany_Bl"),
  cam("tv380us101at280split",     "US-101 : 280 Split",               37.7278, -122.4029, "tv380us101at280split",     "S101_at_280_Split"),
  // I-280
  cam("tv314i280atindianast",     "I-280 : Indiana St",               37.7561, -122.3920, "tv314i280atindianast",     "N280_at_Indiana_St"),
  cam("tv317i2806thstreetofframp", "I-280 : 6th St Offramp",          37.7715, -122.3974, "tv317i2806thstreetofframp", "N280_at_6th"),
  cam("tv322i280us101",           "I-280 : US-101",                   37.7343, -122.4098, "tv322i280us101",           "N280_at_JCT_101"),
  cam("tv323i280atsicklesav",     "I-280 : Sickles Ave",              37.7110, -122.4551, "tv323i280atsicklesav",     "N280_at_Sickles_Av"),
  // Marin / Golden Gate
  cam("tve73us101spenceravenue",  "US-101 : Spencer Ave",             37.8508, -122.4898, "tve73us101spenceravenue",  "N101_at_Spencer_Av"),
  // Peninsula
  cam("tv406us101atairportbl",    "US-101 : Airport Bl (SFO)",        37.6502, -122.4071, "tv406us101atairportbl",    "S101_at_Airport_Bl"),
];
