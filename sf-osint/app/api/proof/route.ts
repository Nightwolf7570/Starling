import { NextResponse } from "next/server";
import sharp from "sharp";
import fs from "fs";
import path from "path";

export const dynamic = "force-dynamic";

/**
 * GET /api/proof?url=<imageUrl>&bbox=y,x,y,x
 * OR
 * GET /api/proof?id=<sightingId>&bbox=y,x,y,x
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const imageUrl = searchParams.get("url");
  const sightingId = searchParams.get("id");

  let imageBuffer: Buffer;

  try {
    if (sightingId) {
      // Read from local storage
      const filePath = path.join(process.cwd(), "proofs", `${sightingId}.jpg`);
      if (!fs.existsSync(filePath)) {
        return NextResponse.json({ error: "Proof not found" }, { status: 404 });
      }
      imageBuffer = fs.readFileSync(filePath);
    } else if (imageUrl) {
      // Fetch from remote URL (legacy/live)
      const response = await fetch(imageUrl, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) {
        return NextResponse.json({ error: "Failed to fetch image" }, { status: 502 });
      }
      imageBuffer = Buffer.from(await response.arrayBuffer());
    } else {
      return NextResponse.json({ error: "Missing url or id parameter" }, { status: 400 });
    }
    
    // Skip annotation for small/placeholder images
    if (imageBuffer.length < 10000) {
      return NextResponse.json({ error: "Image unavailable" }, { status: 404 });
    }
    
    // Get image dimensions
    let metadata;
    try {
      metadata = await sharp(imageBuffer).metadata();
    } catch {
      return NextResponse.json({ error: "Invalid image format" }, { status: 400 });
    }
    
    const width = metadata.width || 640;
    const height = metadata.height || 480;

    // Parse params
    const bboxParam = searchParams.get("bbox");
    const xParam = searchParams.get("x");
    const yParam = searchParams.get("y");
    const cxParam = searchParams.get("cx"); // vehicle center x %
    const cyParam = searchParams.get("cy"); // vehicle center y %

    let rectX = 0, rectY = 0, rectW = 0, rectH = 0;
    let isBox = false;
    let crosshairX: number | null = null;
    let crosshairY: number | null = null;

    if (bboxParam) {
      const parts = bboxParam.split(",").map(p => parseFloat(p));
      if (parts.length === 4) {
        const [ymin, xmin, ymax, xmax] = parts;
        rectX = Math.round((xmin / 100) * width);
        rectY = Math.round((ymin / 100) * height);
        rectW = Math.round(((xmax - xmin) / 100) * width);
        rectH = Math.round(((ymax - ymin) / 100) * height);
        isBox = true;
      }
    } else if (xParam && yParam) {
      const x = parseFloat(xParam);
      const y = parseFloat(yParam);
      const radius = 10;
      rectX = Math.round(((x - radius) / 100) * width);
      rectY = Math.round(((y - radius) / 100) * height);
      rectW = Math.round(((radius * 2) / 100) * width);
      rectH = Math.round(((radius * 2) / 100) * height);
      isBox = true;
    }

    // Vehicle center crosshair
    if (cxParam && cyParam) {
      crosshairX = Math.round((parseFloat(cxParam) / 100) * width);
      crosshairY = Math.round((parseFloat(cyParam) / 100) * height);
    } else if (isBox) {
      // Fall back to bbox center if no explicit center given
      crosshairX = rectX + Math.round(rectW / 2);
      crosshairY = rectY + Math.round(rectH / 2);
    }

    const strokeWidth = Math.max(3, Math.round(Math.min(width, height) * 0.005));
    const arm = Math.max(10, Math.round(Math.min(width, height) * 0.04)); // crosshair arm length

    const crosshairSvg = crosshairX !== null && crosshairY !== null ? `
        <!-- Vehicle center crosshair -->
        <line x1="${crosshairX - arm}" y1="${crosshairY}" x2="${crosshairX + arm}" y2="${crosshairY}" stroke="yellow" stroke-width="2" />
        <line x1="${crosshairX}" y1="${crosshairY - arm}" x2="${crosshairX}" y2="${crosshairY + arm}" stroke="yellow" stroke-width="2" />
        <circle cx="${crosshairX}" cy="${crosshairY}" r="4" fill="yellow" opacity="0.9" />` : "";

    const svgOverlay = `
      <svg width="${width}" height="${height}">
        <rect x="${rectX}" y="${rectY}" width="${rectW}" height="${rectH}" fill="none" stroke="red" stroke-width="${strokeWidth}" />
        <!-- Corner markers -->
        <path d="M${rectX},${rectY + rectH/4} V${rectY} H${rectX + rectW/4}" fill="none" stroke="yellow" stroke-width="${strokeWidth/2}" />
        <path d="M${rectX + rectW - rectW/4},${rectY} H${rectX + rectW} V${rectY + rectH/4}" fill="none" stroke="yellow" stroke-width="${strokeWidth/2}" />
        <path d="M${rectX + rectW},${rectY + rectH - rectH/4} V${rectY + rectH} H${rectX + rectW - rectW/4}" fill="none" stroke="yellow" stroke-width="${strokeWidth/2}" />
        <path d="M${rectX + rectW/4},${rectY + rectH} H${rectX} V${rectY + rectH - rectH/4}" fill="none" stroke="yellow" stroke-width="${strokeWidth/2}" />
        ${crosshairSvg}
        <!-- Label -->
        <rect x="${rectX}" y="${Math.max(0, rectY - 24)}" width="110" height="24" fill="red" rx="2" />
        <text x="${rectX + 55}" y="${Math.max(17, rectY - 7)}" text-anchor="middle" fill="white" font-size="14" font-weight="bold" font-family="Arial, sans-serif">BOLO MATCH</text>
      </svg>
    `;

    // Composite the overlay
    const annotatedImage = await sharp(imageBuffer)
      .composite([{
        input: Buffer.from(svgOverlay),
        top: 0,
        left: 0,
      }])
      .jpeg({ quality: 85 })
      .toBuffer();

    return new NextResponse(new Uint8Array(annotatedImage), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-cache",
      },
    });
  } catch (e: any) {
    console.error("[Proof] Error:", e?.message || e);
    return NextResponse.json({ error: "Failed to process image" }, { status: 500 });
  }
}
