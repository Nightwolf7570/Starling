import { NextResponse } from "next/server";
import { addEvidence } from "@/lib/hypothesis";
import { startEngine } from "@/lib/engine";
import { Evidence, IncidentType } from "@/lib/types";

export const dynamic = "force-dynamic";

const SEED_INCIDENTS: Array<{
  type: IncidentType;
  lat: number;
  lng: number;
  label: string;
  desc: string;
  source: Evidence["source"];
  weight: number;
}> = [
  { type: "accident", lat: 37.7852, lng: -122.4074, label: "Market & 5th St", desc: "Multi-vehicle collision, 2 lanes blocked", source: "511", weight: 0.9 },
  { type: "congestion", lat: 37.7870, lng: -122.3900, label: "I-80 Bay Bridge Approach", desc: "Heavy congestion, delays up to 25 min", source: "511", weight: 0.9 },
  { type: "fire", lat: 37.7793, lng: -122.4193, label: "Civic Center", desc: "Structure fire reported, Engine 5 responding", source: "scanner", weight: 0.7 },
  { type: "construction", lat: 37.7873, lng: -122.4216, label: "Van Ness & Geary", desc: "Lane closure for construction", source: "511", weight: 0.85 },
  { type: "accident", lat: 37.7400, lng: -122.4020, label: "US-101 at Cesar Chavez", desc: "Vehicle accident, CHP on scene", source: "camera", weight: 0.75 },
  { type: "medical", lat: 37.7847, lng: -122.4141, label: "Tenderloin - Turk & Taylor", desc: "Medical emergency, ambulance dispatched", source: "dispatch", weight: 0.85 },
  { type: "hazard", lat: 37.7936, lng: -122.3930, label: "Embarcadero & Howard", desc: "Debris on roadway", source: "scanner", weight: 0.7 },
  { type: "congestion", lat: 37.7500, lng: -122.4100, label: "I-280 at 6th St", desc: "Slow traffic due to incident ahead", source: "camera", weight: 0.75 },
  { type: "police", lat: 37.7609, lng: -122.4350, label: "Castro & 18th St", desc: "Police activity, avoid area", source: "dispatch", weight: 0.85 },
  { type: "road_closure", lat: 37.7749, lng: -122.4194, label: "Market & Van Ness", desc: "Road closed for emergency repairs", source: "511", weight: 0.9 },
  { type: "accident", lat: 37.7813, lng: -122.3956, label: "I-80 at 5th St", desc: "Fender bender, right lane blocked", source: "camera", weight: 0.75 },
  { type: "congestion", lat: 37.7814, lng: -122.4460, label: "Geary & Masonic", desc: "Signal timing issue causing backup", source: "scanner", weight: 0.7 },
  { type: "fire", lat: 37.7305, lng: -122.3880, label: "Bayview - 3rd & Oakdale", desc: "Smoke visible, fire units en route", source: "scanner", weight: 0.7 },
  { type: "hazard", lat: 37.7500, lng: -122.4750, label: "19th Ave & Lincoln", desc: "Fallen tree partially blocking road", source: "dispatch", weight: 0.85 },
  { type: "accident", lat: 37.7727, lng: -122.4047, label: "I-280 at 6th St", desc: "Collision with injuries, 2 units responding", source: "511", weight: 0.9 },
];

export async function POST() {
  startEngine();

  for (const seed of SEED_INCIDENTS) {
    const evidence: Evidence = {
      source: seed.source,
      sourceId: `seed_${seed.label.replace(/\s/g, "_")}_${Date.now()}`,
      timestamp: new Date().toISOString(),
      weight: seed.weight,
      rawData: { seeded: true, label: seed.label },
      summary: seed.desc,
    };

    addEvidence(seed.type, seed.lat, seed.lng, seed.label, seed.desc, evidence);
  }

  return NextResponse.json({ seeded: SEED_INCIDENTS.length });
}
