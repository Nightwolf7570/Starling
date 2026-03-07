import { NextResponse } from "next/server";
import { store } from "@/lib/store";
import { startEngine } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  startEngine();
  const cameras = Array.from(store.cameras.values());
  return NextResponse.json({ cameras });
}
