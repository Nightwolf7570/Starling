"use client";

import { ScannerTranscript } from "@/lib/types";
import { Radio, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface Feed {
  key: string;
  id: string;
  name: string;
  streamUrl: string;
}

interface ScannerFeedProps {
  transcripts: ScannerTranscript[];
}

function timeAgo(ts: string): string {
  const diff = (Date.now() - new Date(ts).getTime()) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export default function ScannerFeed({ transcripts }: ScannerFeedProps) {
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [activeFeed, setActiveFeed] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Fetch available feeds
  useEffect(() => {
    fetch("/api/scanner/feeds")
      .then((r) => r.json())
      .then((d) => setFeeds(d.feeds || []))
      .catch(() => {});
  }, []);

  function toggleFeed(feed: Feed) {
    if (activeFeed === feed.id) {
      // Stop playing
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
      setActiveFeed(null);
    } else {
      // Stop any existing
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }
      // Start new feed
      const audio = new Audio(feed.streamUrl);
      audio.volume = 0.7;
      audio.play().catch(() => {});
      audioRef.current = audio;
      setActiveFeed(feed.id);
    }
  }

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }
    };
  }, []);

  return (
    <div className="flex flex-col h-full">
      {/* Live Audio Feeds */}
      {feeds.length > 0 && (
        <div className="px-3 py-2 border-b border-white/[0.06]">
          <div className="text-[8px] font-mono text-white/25 tracking-[0.15em] uppercase mb-1.5">
            Live Audio
          </div>
          <div className="flex flex-col gap-1">
            {feeds.map((feed) => {
              const isActive = activeFeed === feed.id;
              return (
                <button
                  key={feed.id}
                  onClick={() => toggleFeed(feed)}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded text-left transition-all ${
                    isActive
                      ? "bg-emerald-400/[0.08] border border-emerald-400/20"
                      : "bg-white/[0.02] border border-white/[0.04] hover:bg-white/[0.04] hover:border-white/[0.08]"
                  }`}
                >
                  {isActive ? (
                    <Volume2 size={10} className="text-emerald-400 shrink-0 animate-pulse" />
                  ) : (
                    <VolumeX size={10} className="text-white/20 shrink-0" />
                  )}
                  <span className={`text-[9px] font-mono tracking-wide ${
                    isActive ? "text-emerald-400/80" : "text-white/35"
                  }`}>
                    {feed.name}
                  </span>
                  {isActive && (
                    <span className="ml-auto text-[7px] font-mono text-emerald-400/50 tracking-wider uppercase">
                      Live
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Transcript header */}
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center gap-2">
        <Radio size={10} className="text-emerald-400/50" />
        <span className="text-[10px] font-mono text-white/40 tracking-[0.15em] uppercase">
          Transcripts
        </span>
        <span className="text-[9px] font-mono text-white/20 tabular-nums ml-auto">
          {transcripts.length}
        </span>
      </div>

      {/* Transcript list */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {transcripts.length === 0 ? (
          <div className="p-6 text-white/10 text-[10px] font-mono text-center tracking-widest">
            MONITORING
          </div>
        ) : (
          [...transcripts].reverse().map((t) => (
            <div key={t.id} className="px-4 py-2.5 border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors">
              <div className="flex items-center gap-2 text-[8px] font-mono tabular-nums mb-1">
                <span className="text-white/25">{timeAgo(t.timestamp)}</span>
                {t.incidents.length > 0 && (
                  <span className="text-amber-400/50 uppercase tracking-wider text-[7px] bg-amber-400/[0.06] px-1.5 py-0.5 rounded">
                    {t.incidents[0].type.replace("_", " ")}
                  </span>
                )}
              </div>
              <p className="text-[9px] font-mono text-white/35 leading-relaxed">
                {t.text}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
