// Live scanner audio capture via Broadcastify streams + ffmpeg
// Captures real police/fire/EMS radio audio, chunks it, and returns base64 for Gemini

import { spawn, ChildProcess, execSync } from "child_process";
import fs from "fs";

export interface AudioChunk {
  base64: string;
  mimeType: string;
  durationSecs: number;
  timestamp: string;
  feedId: string;
}

// SF Broadcastify feed IDs (free, no auth required for stream)
// Find more at: https://www.broadcastify.com/listen/ctid/220
export const SF_FEEDS: Record<string, { id: string; name: string }> = {
  "sf-police": { id: "46180", name: "SF Police Dispatch" },
  "sf-fire": { id: "6336", name: "SF Fire & EMS" },
};

/**
 * Stream live scanner audio from Broadcastify via ffmpeg.
 * Each call gets its own ffmpeg process and segment directory.
 */
export function startAudioStream(
  feedId: string,
  chunkSecs: number,
  onChunk: (chunk: AudioChunk) => void,
  onError?: (err: string) => void
): { stop: () => void } {
  const streamUrl = `https://broadcastify.cdnstream1.com/${feedId}`;
  const segmentDir = `/tmp/scanner_segments_${feedId}`;

  execSync(`mkdir -p ${segmentDir} && rm -f ${segmentDir}/chunk_*.mp3`);

  const args = [
    "-y",
    "-i", streamUrl,
    "-ac", "1",
    "-ar", "16000",
    "-b:a", "32k",
    "-f", "segment",
    "-segment_time", String(chunkSecs),
    "-reset_timestamps", "1",
    "-strftime", "0",
    `${segmentDir}/chunk_%04d.mp3`,
  ];

  const proc = spawn("ffmpeg", args, {
    stdio: ["ignore", "pipe", "pipe"],
  });

  let lastChunkIndex = -1;

  const chunkWatcher = setInterval(() => {
    try {
      const files = fs.readdirSync(segmentDir)
        .filter((f) => f.startsWith("chunk_") && f.endsWith(".mp3"))
        .sort();

      // Process completed chunks (all except the last one being written)
      for (let i = 0; i < files.length - 1; i++) {
        const idx = parseInt(files[i].replace("chunk_", "").replace(".mp3", ""));
        if (idx <= lastChunkIndex) continue;

        const filePath = `${segmentDir}/${files[i]}`;
        const buffer = fs.readFileSync(filePath);

        if (buffer.length > 1000) {
          onChunk({
            base64: buffer.toString("base64"),
            mimeType: "audio/mpeg",
            durationSecs: chunkSecs,
            timestamp: new Date().toISOString(),
            feedId,
          });
        }

        fs.unlinkSync(filePath);
        lastChunkIndex = idx;
      }
    } catch {
      // Ignore read errors during startup
    }
  }, 2000);

  proc.stderr?.on("data", (data: Buffer) => {
    const msg = data.toString();
    if (msg.includes("HTTP error") || msg.includes("Error opening")) {
      console.error(`[AudioStream:${feedId}] ffmpeg error:`, msg.trim());
      onError?.(msg.trim());
    }
  });

  proc.on("exit", (code) => {
    console.log(`[AudioStream:${feedId}] ffmpeg exited with code ${code}`);
    clearInterval(chunkWatcher);
  });

  console.log(`[AudioStream:${feedId}] Started (${chunkSecs}s chunks)`);

  return {
    stop: () => {
      clearInterval(chunkWatcher);
      proc.kill("SIGTERM");
      try { execSync(`rm -f ${segmentDir}/chunk_*.mp3`); } catch {}
    },
  };
}

export function getDefaultFeedId(): string {
  return SF_FEEDS["sf-police"].id;
}

export function getStreamUrl(feedId: string): string {
  return `https://broadcastify.cdnstream1.com/${feedId}`;
}
