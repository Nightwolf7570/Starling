// Simple geocoder for SF locations using Nominatim (OSM)
// Bbox-constrained to San Francisco

const SF_BBOX = {
  minLat: 37.7,
  maxLat: 37.82,
  minLng: -122.52,
  maxLng: -122.35,
};

// Common SF location shortcuts
const KNOWN_LOCATIONS: Record<string, { lat: number; lng: number }> = {
  "market street": { lat: 37.7749, lng: -122.4194 },
  "mission street": { lat: 37.7599, lng: -122.4148 },
  "van ness": { lat: 37.7873, lng: -122.4216 },
  "golden gate bridge": { lat: 37.8199, lng: -122.4783 },
  "bay bridge": { lat: 37.7983, lng: -122.3778 },
  "tenderloin": { lat: 37.7847, lng: -122.4141 },
  "soma": { lat: 37.7785, lng: -122.3950 },
  "downtown": { lat: 37.7879, lng: -122.4074 },
  "civic center": { lat: 37.7793, lng: -122.4193 },
  "union square": { lat: 37.7879, lng: -122.4074 },
  "embarcadero": { lat: 37.7936, lng: -122.3930 },
  "fishermans wharf": { lat: 37.8080, lng: -122.4177 },
  "chinatown": { lat: 37.7941, lng: -122.4078 },
  "north beach": { lat: 37.8060, lng: -122.4103 },
  "haight": { lat: 37.7692, lng: -122.4481 },
  "castro": { lat: 37.7609, lng: -122.4350 },
  "sunset": { lat: 37.7527, lng: -122.4934 },
  "richmond": { lat: 37.7800, lng: -122.4769 },
  "bayview": { lat: 37.7305, lng: -122.3880 },
  "potrero hill": { lat: 37.7600, lng: -122.3924 },
  "us-101": { lat: 37.7400, lng: -122.4020 },
  "i-80": { lat: 37.7850, lng: -122.3900 },
  "i-280": { lat: 37.7500, lng: -122.4100 },
  "19th avenue": { lat: 37.7500, lng: -122.4750 },
  "geary": { lat: 37.7814, lng: -122.4460 },
  "divisadero": { lat: 37.7750, lng: -122.4373 },
};

export async function geocodeLocation(
  locationText: string
): Promise<{ lat: number; lng: number } | null> {
  const lower = locationText.toLowerCase().trim();

  // Check known locations first
  for (const [key, coords] of Object.entries(KNOWN_LOCATIONS)) {
    if (lower.includes(key)) return coords;
  }

  // Try Nominatim as fallback
  try {
    const params = new URLSearchParams({
      q: `${locationText}, San Francisco, CA`,
      format: "json",
      limit: "1",
      viewbox: `${SF_BBOX.minLng},${SF_BBOX.maxLat},${SF_BBOX.maxLng},${SF_BBOX.minLat}`,
      bounded: "1",
    });

    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params}`,
      {
        headers: { "User-Agent": "SF-OSINT-Hackathon/1.0" },
        signal: AbortSignal.timeout(5000),
      }
    );

    const data = await res.json();
    if (data.length > 0) {
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
  } catch {
    // Fall through
  }

  return null;
}
