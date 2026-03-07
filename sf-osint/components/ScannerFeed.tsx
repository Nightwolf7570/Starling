"use client";

import { ScannerTranscript } from "@/lib/types";
import { Radio } from "lucide-react";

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
  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center gap-2">
        <Radio size={10} className="text-emerald-400/50 pulse-dot" />
        <span className="text-[10px] font-mono text-white/40 tracking-[0.15em] uppercase">
          Raw Feed
        </span>
        <span className="text-[9px] font-mono text-white/20 tabular-nums ml-auto">
          {transcripts.length}
        </span>
      </div>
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
