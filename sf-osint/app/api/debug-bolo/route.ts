import { NextResponse } from "next/server";
import { store } from "@/lib/store";
import { analyzeCamera } from "@/lib/gemini";
import { fetchCameraImage, getCameras } from "@/lib/cameras";
import { startEngine } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  startEngine();

  const activeBolos = store.getActiveBolos();
  const cam = getCameras()[0];
  const storedCam = store.cameras.get(cam.id);

  let testResult: any = null;
  try {
    const base64 = await fetchCameraImage(cam);
    if (base64) {
      const analysis = await analyzeCamera(base64, cam.name, activeBolos.length > 0 ? activeBolos : undefined);
      testResult = {
        camera: cam.name,
        boloMatches: (analysis as any).boloMatches || [],
        trafficDensity: analysis.trafficDensity,
        incidents: analysis.incidents?.length || 0,
      };
    }
  } catch (e: any) {
    testResult = { error: e.message };
  }

  return NextResponse.json({
    bolosInStore: activeBolos.length,
    boloIds: activeBolos.map(b => b.id),
    boloDescriptions: activeBolos.map(b => b.description),
    testAnalysis: testResult,
  });
}
