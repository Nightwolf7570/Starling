export type IncidentType =
  | "accident"
  | "congestion"
  | "construction"
  | "fire"
  | "medical"
  | "hazard"
  | "police"
  | "road_closure"
  | "weather"
  | "other";

export type HypothesisState =
  | "candidate"
  | "corroborated"
  | "active"
  | "resolving"
  | "cleared";

export type Severity = "low" | "medium" | "high" | "critical";

export type TrafficDensity = "empty" | "light" | "moderate" | "heavy" | "gridlock";

export type EvidenceSource = "511" | "camera" | "scanner" | "dispatch";

export interface Evidence {
  source: EvidenceSource;
  sourceId: string;
  timestamp: string;
  weight: number;
  rawData: any;
  summary?: string;
}

export interface Hypothesis {
  id: string;
  state: HypothesisState;
  type: IncidentType;
  severity: Severity;
  confidence: number;
  lat: number;
  lng: number;
  locationLabel: string;
  description: string;
  evidence: Evidence[];
  detectedAt: string;
  lastUpdatedAt: string;
  decayRate: number;
}

export interface CameraInfo {
  id: string;
  name: string;
  lat: number;
  lng: number;
  imageUrl: string;
  streamUrl?: string;
  lastAnalysis?: CameraAnalysis;
  lastFetched?: string;
}

export interface CameraAnalysis {
  hasIncident: boolean;
  incidents: Array<{
    type: IncidentType;
    description: string;
    severity: Severity;
  }>;
  trafficDensity: TrafficDensity;
  weather?: string;
  timestamp: string;
}

export interface ScannerTranscript {
  id: string;
  text: string;
  timestamp: string;
  incidents: Array<{
    type: IncidentType;
    location?: string;
    description: string;
  }>;
}

export interface RoadSegment {
  id: string;
  name: string;
  polyline: [number, number][];
  freeFlowSpeed: number;
  currentSpeed: number;
  density: TrafficDensity;
  carCount: number;
}

export interface SSEMessage {
  event: string;
  data: any;
}

export interface FeedStatus {
  cameras: { active: number; total: number };
  fiveEleven: "ok" | "error" | "throttled";
  scanner: "live" | "offline" | "replay";
  activeHypotheses: number;
}

export interface Bolo {
  id: string;
  description: string;
  color?: string;
  make?: string;
  model?: string;
  plate?: string;
  direction?: string;
  lastKnownLocation?: string;
  status: "active" | "sighted" | "cleared";
  createdAt: string;
  sightings: BoloSighting[];
}

export interface BoloSighting {
  id: string;
  boloId: string;
  source: "camera" | "scanner";
  sourceId: string;
  location: string;
  lat: number;
  lng: number;
  timestamp: string;
  confidence: number;
  details: string;
  proofImageUrl?: string;
}
