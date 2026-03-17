"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Search, X, Loader2, Brain, ChevronRight, AlertTriangle, Shield } from "lucide-react";

interface QueryResponse {
  answer: string;
  flyTo: { lat: number; lng: number } | null;
  highlightIds: string[];
  filterType: string | null;
  threatLevel: "low" | "moderate" | "elevated" | "high" | "critical";
  recommendations: string[];
  bolo?: any;
}

interface CommandBarProps {
  onFlyTo: (lat: number, lng: number) => void;
  onHighlight: (ids: string[]) => void;
  onFilterType: (type: string | null) => void;
  onBoloCreated?: (bolo: any) => void;
}

const THREAT_COLORS: Record<string, string> = {
  low: "#22c55e",
  moderate: "#eab308",
  elevated: "#f97316",
  high: "#ef4444",
  critical: "#dc2626",
};

const QUICK_QUERIES = [
  "What's happening near YC right now?",
  "/bolo red Nissan heading downtown",
  "Show me all critical incidents",
  "/track white Tesla plate 8ABC123",
  "Any police or fire activity nearby?",
  "/status",
];

// Instant flyTo shortcuts — resolved client-side without hitting Gemini
const LOCATION_SHORTCUTS: Record<string, { lat: number; lng: number }> = {
  "yc": { lat: 37.7604, lng: -122.3886 },
  "yc hq": { lat: 37.7604, lng: -122.3886 },
  "yc office": { lat: 37.7604, lng: -122.3886 },
  "yc headquarters": { lat: 37.7604, lng: -122.3886 },
  "y combinator": { lat: 37.7604, lng: -122.3886 },
  "ycombinator": { lat: 37.7604, lng: -122.3886 },
  "home": { lat: 37.7604, lng: -122.3886 },
  "hq": { lat: 37.7604, lng: -122.3886 },
  "office": { lat: 37.7604, lng: -122.3886 },
  "base": { lat: 37.7604, lng: -122.3886 },
  "bay bridge": { lat: 37.7983, lng: -122.3778 },
  "golden gate": { lat: 37.8199, lng: -122.4783 },
  "golden gate bridge": { lat: 37.8199, lng: -122.4783 },
  "civic center": { lat: 37.7793, lng: -122.4193 },
  "union square": { lat: 37.7879, lng: -122.4074 },
  "embarcadero": { lat: 37.7936, lng: -122.3930 },
  "fishermans wharf": { lat: 37.8080, lng: -122.4177 },
  "chinatown": { lat: 37.7941, lng: -122.4078 },
  "mission": { lat: 37.7599, lng: -122.4148 },
  "castro": { lat: 37.7609, lng: -122.4350 },
  "haight": { lat: 37.7692, lng: -122.4481 },
  "tenderloin": { lat: 37.7847, lng: -122.4141 },
  "soma": { lat: 37.7785, lng: -122.3950 },
  "downtown": { lat: 37.7879, lng: -122.4074 },
  "sfo": { lat: 37.6213, lng: -122.3790 },
  "airport": { lat: 37.6213, lng: -122.3790 },
  "caltrain": { lat: 37.7764, lng: -122.3943 },
};

function tryLocalFlyTo(text: string): { lat: number; lng: number } | null {
  const lower = text.toLowerCase().replace(/[^a-z0-9/ ]/g, "").trim();

  // Handle /move command: "/move downtown", "/move bay bridge"
  const moveMatch = lower.match(/^\/move(?:to)?\s+(.+)$/);
  if (moveMatch) {
    return LOCATION_SHORTCUTS[moveMatch[1].trim()] || null;
  }

  // Only trigger flyTo if query starts with a navigation verb
  const navMatch = lower.match(/^(take me|bring me|go|fly|move|navigate|show me|zoom|head)\s*(to|at|near|over to)?\s+(.+)$/);
  if (!navMatch) return null;

  const destination = navMatch[3].trim();
  if (!destination) return null;

  // Exact match
  if (LOCATION_SHORTCUTS[destination]) return LOCATION_SHORTCUTS[destination];

  // Match if destination is a substring of a shortcut key or vice versa
  for (const [key, coords] of Object.entries(LOCATION_SHORTCUTS)) {
    if (destination.includes(key) || key.includes(destination)) return coords;
  }

  return null;
}

export default function CommandBar({ onFlyTo, onHighlight, onFilterType, onBoloCreated }: CommandBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<QueryResponse | null>(null);
  const [history, setHistory] = useState<Array<{ query: string; response: QueryResponse }>>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.metaKey && e.key === "k") {
        e.preventDefault();
        setOpen(true);
        setResponse(null);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
        setResponse(null);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const handleQuery = useCallback(async (q?: string) => {
    const queryText = q || query.trim();
    if (!queryText) return;

    // Try instant local flyTo first
    const localFlyTo = tryLocalFlyTo(queryText);
    if (localFlyTo) {
      onFlyTo(localFlyTo.lat, localFlyTo.lng);
      setResponse({
        answer: `Flying to location.`,
        flyTo: localFlyTo,
        highlightIds: [],
        filterType: null,
        threatLevel: "low",
        recommendations: [],
      });
      return;
    }

    setLoading(true);
    setResponse(null);

    try {
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: queryText }),
      });
      const data: QueryResponse = await res.json();
      setResponse(data);
      setHistory((prev) => [...prev.slice(-9), { query: queryText, response: data }]);

      if (data.flyTo) {
        onFlyTo(data.flyTo.lat, data.flyTo.lng);
      }
      if (data.highlightIds?.length > 0) {
        onHighlight(data.highlightIds);
      }
      if (data.filterType) {
        onFilterType(data.filterType);
      }
      if (data.bolo && onBoloCreated) {
        onBoloCreated(data.bolo);
      }
    } catch {
      setResponse({
        answer: "Network error. Check connection.",
        flyTo: null,
        highlightIds: [],
        filterType: null,
        threatLevel: "low",
        recommendations: [],
      });
    } finally {
      setLoading(false);
    }
  }, [query, onFlyTo, onHighlight, onFilterType]);

  const threatColor = response ? THREAT_COLORS[response.threatLevel] || THREAT_COLORS.low : null;

  return (
    <div className="relative w-[520px]">
      {/* Response panel (above input) */}
      {open && response && (
        <div
          ref={panelRef}
          className="absolute bottom-full mb-3 w-full bg-[#0a0a14]/95 border border-white/[0.1] rounded-2xl shadow-2xl shadow-black/70 backdrop-blur-xl overflow-hidden"
        >
          {/* Threat level bar */}
          <div className="flex items-center gap-2 px-5 py-2.5 border-b border-white/[0.06]">
            <Shield size={11} style={{ color: threatColor || undefined }} />
            <span
              className="text-[9px] font-mono tracking-[0.2em] uppercase"
              style={{ color: threatColor || undefined }}
            >
              {response.threatLevel} threat
            </span>
            <div className="flex-1" />
            <span className="text-[8px] font-mono text-white/20">
              {new Date().toLocaleTimeString()}
            </span>
          </div>

          {/* Answer */}
          <div className="px-5 py-4">
            <p className="text-[13px] font-mono text-white/85 leading-relaxed whitespace-pre-wrap">
              {response.answer}
            </p>
          </div>

          {/* Recommendations */}
          {response.recommendations?.length > 0 && (
            <div className="px-5 pb-4 space-y-1.5">
              <div className="text-[8px] font-mono text-white/25 tracking-[0.2em] uppercase mb-1">
                Recommendations
              </div>
              {response.recommendations.map((rec, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 text-[11px] font-mono text-white/60 bg-white/[0.03] border border-white/[0.05] rounded-lg px-3 py-2"
                >
                  <ChevronRight size={10} className="text-white/20 mt-0.5 flex-shrink-0" />
                  {rec}
                </div>
              ))}
            </div>
          )}

          {/* Highlighted incidents count */}
          {response.highlightIds?.length > 0 && (
            <div className="px-5 pb-3">
              <span className="text-[9px] font-mono text-cyan-400/50">
                {response.highlightIds.length} incident{response.highlightIds.length > 1 ? "s" : ""} highlighted on map
              </span>
            </div>
          )}
        </div>
      )}

      {/* Quick queries (when open, no response yet, no query typed) */}
      {open && !response && !loading && !query && (
        <div className="absolute bottom-full mb-3 w-full bg-[#0a0a14]/95 border border-white/[0.1] rounded-2xl shadow-2xl shadow-black/70 backdrop-blur-xl overflow-hidden">
          <div className="px-5 py-2.5 border-b border-white/[0.06]">
            <span className="text-[8px] font-mono text-white/25 tracking-[0.2em] uppercase">
              Ask the City
            </span>
          </div>
          {QUICK_QUERIES.map((q, i) => (
            <button
              key={i}
              onClick={() => { setQuery(q); handleQuery(q); }}
              className="flex items-center gap-3 w-full px-5 py-2.5 text-left hover:bg-white/[0.04] transition-colors group"
            >
              <Brain size={12} className="text-white/15 group-hover:text-white/40 shrink-0" />
              <span className="text-[12px] font-mono text-white/40 group-hover:text-white/70 tracking-wide">
                {q}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Loading state */}
      {open && loading && (
        <div className="absolute bottom-full mb-3 w-full bg-[#0a0a14]/95 border border-white/[0.1] rounded-2xl shadow-2xl shadow-black/70 backdrop-blur-xl overflow-hidden">
          <div className="flex items-center gap-3 px-5 py-6">
            <div className="relative">
              <Loader2 size={16} className="text-cyan-400/60 animate-spin" />
              <div className="absolute inset-0 blur-md bg-cyan-400/20 rounded-full animate-pulse" />
            </div>
            <span className="text-[11px] font-mono text-white/40 tracking-wider">
              Analyzing city data...
            </span>
          </div>
        </div>
      )}

      {/* Input pill */}
      <div
        className="flex items-center bg-[#0a0a14]/90 border border-white/[0.1] rounded-full shadow-2xl shadow-black/50 backdrop-blur-xl px-5 py-3 cursor-text"
        onClick={() => {
          if (!open) {
            setOpen(true);
            setResponse(null);
            setTimeout(() => inputRef.current?.focus(), 50);
          }
        }}
      >
        {loading ? (
          <Loader2 size={18} className="text-cyan-400/50 animate-spin shrink-0" />
        ) : (
          <Brain size={18} className="text-white/30 shrink-0" />
        )}
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true); }}
          onFocus={() => { setOpen(true); }}
          onBlur={() => { setTimeout(() => { if (!response && !query && !loading) { setOpen(false); } }, 300); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleQuery();
            if (e.key === "Escape") { setOpen(false); setQuery(""); setResponse(null); (e.target as HTMLInputElement).blur(); }
          }}
          placeholder="Ask the city anything..."
          className="bg-transparent text-sm font-mono text-white/90 placeholder:text-white/20 px-3 py-0 w-full outline-none tracking-wider"
        />
        {(query || response) && (
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { setQuery(""); setResponse(null); }}
            className="text-white/20 hover:text-white/50 shrink-0"
          >
            <X size={16} />
          </button>
        )}
        {!open && !query && (
          <kbd className="text-[10px] font-mono text-white/15 shrink-0 flex items-center gap-1">
            <span>&#8984;K</span>
          </kbd>
        )}
      </div>
    </div>
  );
}
