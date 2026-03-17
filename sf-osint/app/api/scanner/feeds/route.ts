import { NextResponse } from "next/server";
import { SF_FEEDS, getStreamUrl } from "@/lib/openmhz";

export const dynamic = "force-dynamic";

export async function GET() {
  const feeds = Object.entries(SF_FEEDS).map(([key, info]) => ({
    key,
    id: info.id,
    name: info.name,
    streamUrl: getStreamUrl(info.id),
  }));

  return NextResponse.json({ feeds });
}
