import { NextResponse } from "next/server";
import { addEvidence } from "@/lib/hypothesis";
import { startEngine } from "@/lib/engine";
import { Evidence, IncidentType } from "@/lib/types";

export const dynamic = "force-dynamic";

// Focused around YC office (37.7604, -122.3886) in SoMa/Dogpatch
const SEED_INCIDENTS: Array<{
  type: IncidentType;
  lat: number;
  lng: number;
  label: string;
  desc: string;
  source: Evidence["source"];
  weight: number;
}> = [
  // === NEAR YC (within 0.5 mi) ===
  { type: "accident", lat: 37.7621, lng: -122.3901, label: "3rd St & Mariposa", desc: "Two-vehicle collision at intersection, one lane blocked. Tow truck en route, expect 15-min delays on 3rd St northbound.", source: "camera", weight: 0.75 },
  { type: "congestion", lat: 37.7585, lng: -122.3870, label: "I-280 at Mariposa On-Ramp", desc: "Heavy merge congestion, speeds down to 12 mph. Backed up onto surface streets affecting Mariposa and Pennsylvania Ave.", source: "511", weight: 0.9 },
  { type: "construction", lat: 37.7635, lng: -122.3865, label: "18th St & Minnesota", desc: "Sewer line repair, eastbound lane closed through end of week. Flaggers controlling alternating traffic.", source: "511", weight: 0.85 },
  { type: "medical", lat: 37.7590, lng: -122.3910, label: "Dogpatch - 22nd & 3rd St", desc: "Medical emergency reported, Engine 35 and Medic 49 dispatched. One lane of 3rd St blocked by emergency vehicles.", source: "dispatch", weight: 0.85 },

  // === SOMA / MISSION BAY (0.5 - 1 mi) ===
  { type: "accident", lat: 37.7710, lng: -122.3920, label: "King St & 4th St", desc: "Multi-vehicle fender bender near Caltrain station. Right lane blocked, causing backup on 4th St. CHP on scene.", source: "511", weight: 0.9 },
  { type: "fire", lat: 37.7680, lng: -122.3945, label: "Mission Bay - 16th & Owens", desc: "Smoke reported from construction site, 2 engines responding. No structure involvement confirmed yet.", source: "scanner", weight: 0.7 },
  { type: "hazard", lat: 37.7650, lng: -122.3850, label: "Illinois St near Pier 70", desc: "Large pothole opened on Illinois St northbound, vehicles swerving. SFMTA notified for emergency repair.", source: "scanner", weight: 0.7 },
  { type: "congestion", lat: 37.7740, lng: -122.3893, label: "I-280 at King St Exit", desc: "Exit ramp backup extending 0.5 miles on I-280. AT&T Park event pre-traffic contributing to delays.", source: "camera", weight: 0.75 },

  // === BROADER SF (1-3 mi) ===
  { type: "police", lat: 37.7770, lng: -122.3960, label: "Brannan & 4th St", desc: "SFPD conducting traffic stop with multiple units. Two right lanes blocked on Brannan, diverting traffic to Bryant.", source: "dispatch", weight: 0.85 },
  { type: "accident", lat: 37.7852, lng: -122.4074, label: "Market & 5th St", desc: "Cyclist struck by vehicle, injuries reported. Intersection partially blocked, heavy pedestrian area. Ambulance on scene.", source: "511", weight: 0.9 },
  { type: "road_closure", lat: 37.7793, lng: -122.4193, label: "Market & Van Ness", desc: "Emergency water main repair. Full road closure on Market between Van Ness and Franklin. Detour via Hayes.", source: "511", weight: 0.9 },
  { type: "fire", lat: 37.7847, lng: -122.4141, label: "Tenderloin - Turk & Taylor", desc: "2-alarm structure fire, 4 engines on scene. Turk St closed between Taylor and Jones. Heavy smoke, avoid area.", source: "scanner", weight: 0.7 },
  { type: "congestion", lat: 37.7870, lng: -122.3900, label: "I-80 Bay Bridge Approach", desc: "Metering lights active, 30-minute delays to bridge. Congestion extending back to 5th St on-ramp.", source: "511", weight: 0.9 },

  // Multi-source corroborated incident (add second evidence)
  { type: "accident", lat: 37.7621, lng: -122.3905, label: "3rd St & Mariposa", desc: "Scanner confirms collision at 3rd and Mariposa, unit 45 on scene. Requesting tow for silver sedan.", source: "scanner", weight: 0.7 },
  { type: "accident", lat: 37.7710, lng: -122.3925, label: "King St & 4th St", desc: "Camera shows 3 vehicles involved in rear-end chain collision. Traffic backed up past Channel St.", source: "camera", weight: 0.75 },
];

export async function POST() {
  startEngine();

  for (const seed of SEED_INCIDENTS) {
    const evidence: Evidence = {
      source: seed.source,
      sourceId: `seed_${seed.source}_${seed.label.replace(/\s/g, "_")}_${Date.now()}`,
      timestamp: new Date(Date.now() - Math.random() * 600000).toISOString(), // stagger over last 10 min
      weight: seed.weight,
      rawData: { seeded: true, label: seed.label },
      summary: seed.desc,
    };

    addEvidence(seed.type, seed.lat, seed.lng, seed.label, seed.desc, evidence);
  }

  return NextResponse.json({ seeded: SEED_INCIDENTS.length });
}
