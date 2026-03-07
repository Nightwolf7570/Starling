import { CameraInfo } from "./types";

// Caltrans District 4 cameras in/around San Francisco
export const SF_CAMERAS: CameraInfo[] = [
  { id: "d4-101-001", name: "US-101 at Cesar Chavez", lat: 37.7497, lng: -122.4033, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv304us101atcesarchavezst/tv304us101atcesarchavezst.jpg" },
  { id: "d4-101-002", name: "US-101 at Silver Ave", lat: 37.7327, lng: -122.4052, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv336us101atsilvavenue/tv336us101atsilvavenue.jpg" },
  { id: "d4-80-001", name: "I-80 Bay Bridge Approach", lat: 37.7876, lng: -122.3884, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv314i80justwestofbaybridge/tv314i80justwestofbaybridge.jpg" },
  { id: "d4-80-002", name: "I-80 at 5th St", lat: 37.7813, lng: -122.3956, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv302i80at5thst/tv302i80at5thst.jpg" },
  { id: "d4-280-001", name: "I-280 at 6th St", lat: 37.7727, lng: -122.4047, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv303i280at6thstreet/tv303i280at6thstreet.jpg" },
  { id: "d4-280-002", name: "I-280 at Mariposa", lat: 37.7639, lng: -122.4003, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv341i280southofmariposast/tv341i280southofmariposast.jpg" },
  { id: "d4-101-003", name: "US-101 at Alemany", lat: 37.7227, lng: -122.4200, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv380us101atalemanyblvd/tv380us101atalemanyblvd.jpg" },
  { id: "d4-101-004", name: "US-101 at 3rd St", lat: 37.7550, lng: -122.3920, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv340us101at3rdst/tv340us101at3rdst.jpg" },
  { id: "d4-80-003", name: "I-80 at Fremont St", lat: 37.7869, lng: -122.3920, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv311i80atfremontstoc/tv311i80atfremontstoc.jpg" },
  { id: "d4-80-004", name: "I-80 at 4th St", lat: 37.7818, lng: -122.3975, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv301i80at4thst/tv301i80at4thst.jpg" },
  { id: "d4-101-005", name: "US-101 at Vermont", lat: 37.7543, lng: -122.4041, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv338us101atvermontst/tv338us101atvermontst.jpg" },
  { id: "d4-280-003", name: "I-280 at Ocean Ave", lat: 37.7236, lng: -122.4512, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv345i280atoceanave/tv345i280atoceanave.jpg" },
  { id: "d4-101-006", name: "US-101 at Candlestick", lat: 37.7119, lng: -122.3889, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv370us101atcandlestick/tv370us101atcandlestick.jpg" },
  { id: "d4-280-004", name: "I-280 at San Jose Ave", lat: 37.7350, lng: -122.4250, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv348i280atsanjoseave/tv348i280atsanjoseave.jpg" },
  { id: "d4-101-007", name: "US-101 at Paul Ave", lat: 37.7270, lng: -122.4010, imageUrl: "https://cwwp2.dot.ca.gov/data/d4/cctv/image/tv337us101atpaulave/tv337us101atpaulave.jpg" },
];

export async function fetchCameraImage(camera: CameraInfo): Promise<string | null> {
  try {
    const response = await fetch(camera.imageUrl, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    return Buffer.from(buffer).toString("base64");
  } catch (e) {
    console.error(`Failed to fetch camera ${camera.id}:`, e);
    return null;
  }
}
