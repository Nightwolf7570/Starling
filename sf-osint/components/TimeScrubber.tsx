"use client";

import { useState, useEffect, useCallback } from "react";
import { Play, Pause, SkipForward } from "lucide-react";

export type TimeMode = "live" | "history" | "forecast";

interface TimeScrubberProps {
  onModeChange?: (mode: TimeMode) => void;
}

const PRESETS = [
  { label: "-6h", offset: -6 * 60 },
  { label: "-30m", offset: -30 },
  { label: "NOW", offset: 0 },
  { label: "+30m", offset: 30 },
];

const SPEEDS = [1, 4, 16];

function formatTime(d: Date): string {
  return d.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function TimeScrubber({ onModeChange }: TimeScrubberProps) {
  const [activePreset, setActivePreset] = useState(2); // "NOW"
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [timeStr, setTimeStr] = useState("");
  const [latencyMs, setLatencyMs] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setTimeStr(formatTime(new Date()));
    setLatencyMs(Math.floor(30 + Math.random() * 40));
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const iv = setInterval(() => {
      if (activePreset === 2) {
        setTimeStr(formatTime(new Date()));
      }
      setLatencyMs(Math.floor(30 + Math.random() * 40));
    }, 1000);
    return () => clearInterval(iv);
  }, [activePreset, mounted]);

  const handlePreset = useCallback((idx: number) => {
    setActivePreset(idx);
    const offset = PRESETS[idx].offset;
    if (offset === 0) {
      setTimeStr(formatTime(new Date()));
      setPlaying(false);
      onModeChange?.("live");
    } else if (offset > 0) {
      setTimeStr(formatTime(new Date(Date.now() + offset * 60 * 1000)));
      onModeChange?.("forecast");
    } else {
      setTimeStr(formatTime(new Date(Date.now() + offset * 60 * 1000)));
      onModeChange?.("history");
    }
  }, [onModeChange]);

  const cycleSpeed = useCallback(() => {
    setSpeedIdx((prev) => (prev + 1) % SPEEDS.length);
  }, []);

  const isLive = activePreset === 2;
  const isForecast = PRESETS[activePreset]?.offset > 0;

  return (
    <div className="flex items-center gap-3 px-4 py-1.5 bg-black/40 border-b border-white/[0.06]">
      {/* Live indicator */}
      <div className="flex items-center gap-1.5">
        {isLive ? (
          <div className="flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 pulse-dot" />
            <span className="text-[9px] font-mono text-emerald-400/90 tracking-wider">LIVE</span>
          </div>
        ) : isForecast ? (
          <div className="flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-amber-400/80" />
            <span className="text-[9px] font-mono text-amber-400/70 tracking-wider">FORECAST</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-blue-400/80" />
            <span className="text-[9px] font-mono text-blue-400/70 tracking-wider">HISTORY</span>
          </div>
        )}
      </div>

      {/* Divider */}
      <div className="w-px h-3 bg-white/[0.08]" />

      {/* Time presets */}
      <div className="flex items-center gap-0.5">
        {PRESETS.map((p, i) => (
          <button
            key={p.label}
            onClick={() => handlePreset(i)}
            className={`px-2 py-0.5 text-[9px] font-mono tracking-wider rounded-sm transition-colors ${
              i === activePreset
                ? "bg-white/10 text-white/90"
                : "text-white/30 hover:text-white/50 hover:bg-white/[0.03]"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Divider */}
      <div className="w-px h-3 bg-white/[0.08]" />

      {/* Playback controls */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => setPlaying(!playing)}
          className="p-0.5 text-white/30 hover:text-white/60 transition-colors"
          disabled={isLive}
        >
          {playing ? <Pause size={10} /> : <Play size={10} />}
        </button>
        <button
          onClick={cycleSpeed}
          className="text-[8px] font-mono text-white/25 hover:text-white/50 transition-colors tabular-nums w-6 text-center"
          disabled={isLive}
        >
          {SPEEDS[speedIdx]}x
        </button>
      </div>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Current time display */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-mono text-white/50 tabular-nums">
          {timeStr || "--:--:--"}
        </span>
        {isLive && (
          <span className="text-[8px] font-mono text-white/20 tabular-nums">
            {latencyMs}ms
          </span>
        )}
      </div>
    </div>
  );
}
