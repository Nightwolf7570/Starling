"use client";

import { Hypothesis, EvidenceSource } from "@/lib/types";
import { AlertTriangle, Flame, Car, Shield, Construction, CloudRain, Ban, Activity, Radio, Camera, Rss, Phone } from "lucide-react";

interface HypothesisPanelProps {
  hypotheses: Hypothesis[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

const TYPE_ICONS: Record<string, any> = {
  accident: Car,
  fire: Flame,
  congestion: Activity,
  construction: Construction,
  medical: Activity,
  hazard: AlertTriangle,
  police: Shield,
  road_closure: Ban,
  weather: CloudRain,
  other: Radio,
};

const SOURCE_ICONS: Record<string, any> = {
  "511": Rss,
  camera: Camera,
  scanner: Radio,
  dispatch: Phone,
};

const SEVERITY_COLORS: Record<string, string> = {
  critical: "#ef4444",
  high: "#f97316",
  medium: "#eab308",
  low: "#06b6d4",
};

const STATE_LABELS: Record<string, { label: string; color: string }> = {
  candidate: { label: "CANDIDATE", color: "text-white/20" },
  corroborated: { label: "CORROBORATED", color: "text-emerald-400/60" },
  active: { label: "ACTIVE", color: "text-emerald-400/70" },
  resolving: { label: "RESOLVING", color: "text-amber-400/60" },
  cleared: { label: "CLEARED", color: "text-white/20" },
};

function timeAgo(ts: string): string {
  const diff = (Date.now() - new Date(ts).getTime()) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export default function HypothesisPanel({ hypotheses, selectedId, onSelect }: HypothesisPanelProps) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {hypotheses.length === 0 ? (
          <div className="p-6 text-white/15 text-[10px] font-mono text-center tracking-widest">
            AWAITING SIGNALS
          </div>
        ) : (
          hypotheses.map((hyp) => {
            const Icon = TYPE_ICONS[hyp.type] || AlertTriangle;
            const isSelected = hyp.id === selectedId;
            const color = SEVERITY_COLORS[hyp.severity];
            const stateInfo = STATE_LABELS[hyp.state] || STATE_LABELS.candidate;

            return (
              <div
                key={hyp.id}
                onClick={() => onSelect(isSelected ? null : hyp.id)}
                className={`px-4 py-3.5 cursor-pointer transition-all border-b border-white/[0.04] ${
                  isSelected ? "bg-white/[0.04]" : "hover:bg-white/[0.02]"
                }`}
              >
                {/* Header row: icon + type + severity dot */}
                <div className="flex items-center gap-2 mb-1.5">
                  <Icon size={12} style={{ color }} className="flex-shrink-0" />
                  <span className="text-[10px] font-mono text-white/70 tracking-wider uppercase flex-1">
                    {hyp.type.replace("_", " ")}
                  </span>
                  <div
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${hyp.severity === "critical" ? "pulse-dot" : ""}`}
                    style={{ backgroundColor: color }}
                  />
                </div>

                {/* Location */}
                <p className="text-[11px] font-mono text-white/55 leading-relaxed mb-1">
                  {hyp.locationLabel}
                </p>

                {/* Description */}
                <p className="text-[9px] font-mono text-white/30 leading-relaxed mb-2.5 line-clamp-2">
                  {hyp.description}
                </p>

                {/* Confidence bar */}
                <div className="flex items-center gap-2 mb-2">
                  <div className="flex-1 h-1 bg-white/[0.06] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${hyp.confidence * 100}%`,
                        backgroundColor: color,
                        opacity: 0.7,
                      }}
                    />
                  </div>
                  <span className="text-[9px] font-mono text-white/40 tabular-nums w-7 text-right">
                    {(hyp.confidence * 100).toFixed(0)}%
                  </span>
                </div>

                {/* Metadata row: state, sources, time */}
                <div className="flex items-center gap-2 text-[8px] font-mono">
                  <span className={stateInfo.color}>{stateInfo.label}</span>
                  <span className="text-white/[0.06]">|</span>

                  {/* Source icons */}
                  <div className="flex items-center gap-1">
                    {Array.from(new Set(hyp.evidence.map((e) => e.source))).map((src) => {
                      const SrcIcon = SOURCE_ICONS[src] || Radio;
                      return (
                        <div key={src} className="flex items-center gap-0.5" title={src}>
                          <SrcIcon size={8} className="text-white/25" />
                        </div>
                      );
                    })}
                    <span className="text-white/20 tabular-nums ml-0.5">
                      {hyp.evidence.length}
                    </span>
                  </div>

                  <span className="text-white/[0.06]">|</span>
                  <span className="text-white/20">{timeAgo(hyp.lastUpdatedAt)}</span>
                </div>

                {/* Expanded evidence chain */}
                {isSelected && hyp.evidence.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    <div className="text-[8px] font-mono text-white/25 tracking-wider uppercase mb-1">
                      Evidence Chain
                    </div>
                    {hyp.evidence.map((ev, i) => {
                      const EvIcon = SOURCE_ICONS[ev.source] || Radio;
                      return (
                        <div key={i} className="flex items-start gap-2 text-[9px] font-mono bg-white/[0.02] border border-white/[0.05] rounded px-2.5 py-1.5">
                          <EvIcon size={9} className="text-white/25 mt-0.5 flex-shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-white/40 uppercase tracking-wider">{ev.source}</span>
                              <span className="text-white/15">{timeAgo(ev.timestamp)}</span>
                            </div>
                            {ev.summary && (
                              <p className="text-white/30 mt-0.5 leading-relaxed">{ev.summary}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
