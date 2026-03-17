"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Volume2, VolumeX } from "lucide-react";

interface NarrationData {
  text: string;
  audio: string | null;
  timestamp: string;
}

interface NarrationPanelProps {
  narration: NarrationData | null;
}

export default function NarrationPanel({ narration }: NarrationPanelProps) {
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [displayText, setDisplayText] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const prevTimestamp = useRef<string | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const pendingAudioRef = useRef<string | null>(null);

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current || audioContextRef.current.state === "closed") {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
  }, []);

  // Unlock AudioContext on first user interaction anywhere on page
  useEffect(() => {
    const unlock = () => {
      const ctx = getAudioContext();
      if (ctx.state === "suspended") {
        ctx.resume().then(() => {
          setUnlocked(true);
          console.log("[NarrationPanel] AudioContext unlocked");
          // Play pending audio if any
          if (pendingAudioRef.current) {
            playAudioData(pendingAudioRef.current);
            pendingAudioRef.current = null;
          }
        });
      } else {
        setUnlocked(true);
      }
    };
    document.addEventListener("click", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => {
      document.removeEventListener("click", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, [getAudioContext]);

  useEffect(() => {
    return () => {
      if (sourceRef.current) {
        try { sourceRef.current.stop(); } catch {}
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch {}
      }
    };
  }, []);

  const playAudioData = useCallback(async (base64Audio: string) => {
    try {
      const ctx = getAudioContext();
      if (ctx.state === "suspended") await ctx.resume();

      if (sourceRef.current) {
        try { sourceRef.current.stop(); } catch {}
      }

      const binaryStr = atob(base64Audio);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      sourceRef.current = source;
      setSpeaking(true);

      source.onended = () => {
        setSpeaking(false);
        sourceRef.current = null;
      };

      source.start(0);
    } catch (err) {
      console.error("[NarrationPanel] Audio playback error:", err);
      setSpeaking(true);
      setTimeout(() => setSpeaking(false), 5000);
    }
  }, [getAudioContext]);

  useEffect(() => {
    if (!narration || narration.timestamp === prevTimestamp.current) return;
    prevTimestamp.current = narration.timestamp;
    setDisplayText(narration.text);

    if (!narration.audio || muted) {
      setSpeaking(true);
      const timeout = setTimeout(() => setSpeaking(false), 5000);
      return () => clearTimeout(timeout);
    }

    if (!unlocked) {
      // Store audio for playback after user interaction unlocks AudioContext
      pendingAudioRef.current = narration.audio;
      setSpeaking(true);
      const timeout = setTimeout(() => setSpeaking(false), 5000);
      return () => clearTimeout(timeout);
    }

    playAudioData(narration.audio);
  }, [narration, muted, unlocked, playAudioData]);

  if (!displayText) return null;

  return (
    <div className="absolute bottom-20 left-4 z-30 max-w-xs">
      <div className="bg-black/70 backdrop-blur-md border border-white/[0.08] rounded-lg px-3 py-2.5 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-2">
            <div
              className={`w-1.5 h-1.5 rounded-full ${
                speaking ? "bg-red-500 pulse-dot" : "bg-white/20"
              }`}
            />
            <span className="text-[8px] font-mono tracking-[0.2em] uppercase text-white/40">
              {speaking ? "ANALYST SPEAKING" : "ANALYST IDLE"}
            </span>
          </div>
          <button
            onClick={() => {
              setMuted(!muted);
              if (!muted && sourceRef.current) {
                try { sourceRef.current.stop(); } catch {}
                setSpeaking(false);
              }
            }}
            className="text-white/30 hover:text-white/60 transition-colors p-0.5"
          >
            {muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
          </button>
        </div>

        {/* Waveform animation */}
        {speaking && (
          <div className="flex items-end gap-[2px] h-3 mb-1.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="w-[2px] bg-red-500/60 rounded-full narration-bar"
                style={{ animationDelay: `${i * 0.12}s` }}
              />
            ))}
          </div>
        )}

        {/* Text */}
        <p className="text-[10px] leading-relaxed text-white/70 font-mono">
          {displayText}
        </p>

        {/* Timestamp */}
        <div className="mt-1.5 text-[7px] font-mono text-white/20">
          {narration && new Date(narration.timestamp).toLocaleTimeString()}
        </div>
      </div>
    </div>
  );
}
