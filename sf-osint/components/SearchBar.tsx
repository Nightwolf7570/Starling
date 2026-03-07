"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { Search, X, MapPin } from "lucide-react";

interface SearchBarProps {
  onFlyTo: (lat: number, lng: number, label: string) => void;
}

const PRESETS: Record<string, { lat: number; lng: number }> = {
  "yc office": { lat: 37.7604, lng: -122.3886 },
  "y combinator": { lat: 37.7604, lng: -122.3886 },
  "salesforce tower": { lat: 37.7897, lng: -122.3972 },
  "transamerica pyramid": { lat: 37.7952, lng: -122.4028 },
  "golden gate bridge": { lat: 37.8199, lng: -122.4783 },
  "bay bridge": { lat: 37.7983, lng: -122.3778 },
  "coit tower": { lat: 37.8024, lng: -122.4058 },
  "city hall": { lat: 37.7793, lng: -122.4193 },
  "civic center": { lat: 37.7793, lng: -122.4193 },
  "union square": { lat: 37.7879, lng: -122.4074 },
  "ferry building": { lat: 37.7956, lng: -122.3935 },
  "pier 39": { lat: 37.8087, lng: -122.4098 },
  "fishermans wharf": { lat: 37.8080, lng: -122.4177 },
  "oracle park": { lat: 37.7786, lng: -122.3893 },
  "at&t park": { lat: 37.7786, lng: -122.3893 },
  "chase center": { lat: 37.7680, lng: -122.3877 },
  "moscone center": { lat: 37.7840, lng: -122.4010 },
  "chinatown": { lat: 37.7941, lng: -122.4078 },
  "north beach": { lat: 37.8060, lng: -122.4103 },
  "haight ashbury": { lat: 37.7692, lng: -122.4481 },
  "castro": { lat: 37.7609, lng: -122.4350 },
  "mission district": { lat: 37.7599, lng: -122.4148 },
  "tenderloin": { lat: 37.7847, lng: -122.4141 },
  "soma": { lat: 37.7785, lng: -122.3950 },
  "financial district": { lat: 37.7946, lng: -122.3999 },
  "embarcadero": { lat: 37.7936, lng: -122.3930 },
  "presidio": { lat: 37.7989, lng: -122.4662 },
  "golden gate park": { lat: 37.7694, lng: -122.4862 },
  "twin peaks": { lat: 37.7544, lng: -122.4477 },
  "alcatraz": { lat: 37.8267, lng: -122.4230 },
  "treasure island": { lat: 37.8235, lng: -122.3708 },
  "ggp": { lat: 37.7694, lng: -122.4862 },
  "sf moma": { lat: 37.7857, lng: -122.4011 },
  "japan town": { lat: 37.7854, lng: -122.4294 },
  "japantown": { lat: 37.7854, lng: -122.4294 },
  "pac heights": { lat: 37.7925, lng: -122.4382 },
  "pacific heights": { lat: 37.7925, lng: -122.4382 },
  "nob hill": { lat: 37.7930, lng: -122.4161 },
  "russian hill": { lat: 37.8011, lng: -122.4194 },
  "lombard street": { lat: 37.8021, lng: -122.4187 },
  "ucsf": { lat: 37.7626, lng: -122.4580 },
  "sf general": { lat: 37.7554, lng: -122.4047 },
  "sfo": { lat: 37.6213, lng: -122.3790 },
  "dogpatch": { lat: 37.7614, lng: -122.3871 },
  "potrero hill": { lat: 37.7600, lng: -122.3924 },
  "bayview": { lat: 37.7305, lng: -122.3880 },
  "sunset": { lat: 37.7527, lng: -122.4934 },
  "richmond": { lat: 37.7800, lng: -122.4769 },
  "google sf": { lat: 37.7899, lng: -122.3901 },
  "meta sf": { lat: 37.7852, lng: -122.4005 },
  "openai": { lat: 37.7955, lng: -122.4034 },
  "anthropic": { lat: 37.7869, lng: -122.3994 },
};

export default function SearchBar({ onFlyTo }: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.metaKey && e.key === "k") {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const suggestions = useMemo(() => {
    if (!query.trim()) return [];
    const lower = query.toLowerCase();
    return Object.entries(PRESETS)
      .filter(([key]) => key.includes(lower) || lower.includes(key))
      .slice(0, 6);
  }, [query]);

  const handleSearch = async () => {
    const q = query.trim();
    if (!q) return;

    const lower = q.toLowerCase();
    for (const [key, coords] of Object.entries(PRESETS)) {
      if (lower.includes(key) || key.includes(lower)) {
        onFlyTo(coords.lat, coords.lng, q);
        setOpen(false);
        setQuery("");
        return;
      }
    }

    setLoading(true);
    try {
      const params = new URLSearchParams({
        q: `${q}, San Francisco, CA`,
        format: "json",
        limit: "1",
      });
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: { "User-Agent": "SF-OSINT-Hackathon/1.0" },
      });
      const data = await res.json();
      if (data.length > 0) {
        onFlyTo(parseFloat(data[0].lat), parseFloat(data[0].lon), q);
        setOpen(false);
        setQuery("");
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  const selectPreset = (key: string, coords: { lat: number; lng: number }) => {
    onFlyTo(coords.lat, coords.lng, key);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative w-[420px]">
      {/* Suggestions (appear above the input) */}
      {open && suggestions.length > 0 && (
        <div className="absolute bottom-full mb-2 w-full bg-[#0c0c14]/95 border border-white/[0.08] rounded-2xl shadow-2xl shadow-black/60 backdrop-blur-xl overflow-hidden">
          {suggestions.map(([key, coords]) => (
            <button
              key={key}
              onClick={() => selectPreset(key, coords)}
              className="flex items-center gap-3 w-full px-5 py-2.5 text-left hover:bg-white/[0.06] transition-colors group"
            >
              <MapPin size={14} className="text-white/20 group-hover:text-white/50 shrink-0" />
              <div>
                <div className="text-sm font-mono text-white/70 group-hover:text-white/90 tracking-wide capitalize">
                  {key}
                </div>
                <div className="text-[10px] font-mono text-white/20 tabular-nums">
                  {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Search pill — always visible */}
      <div
        className="flex items-center bg-[#0c0c14]/90 border border-white/[0.1] rounded-full shadow-2xl shadow-black/50 backdrop-blur-xl px-5 py-3 cursor-text"
        onClick={() => {
          if (!open) {
            setOpen(true);
            setTimeout(() => inputRef.current?.focus(), 50);
          }
        }}
      >
        <Search size={18} className="text-white/30 shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => { setTimeout(() => { setOpen(false); }, 200); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSearch();
            if (e.key === "Escape") { setOpen(false); setQuery(""); (e.target as HTMLInputElement).blur(); }
          }}
          placeholder="Search location..."
          className="bg-transparent text-sm font-mono text-white/90 placeholder:text-white/20 px-3 py-0 w-full outline-none tracking-wider"
        />
        {loading && (
          <div className="w-4 h-4 border-2 border-white/10 border-t-white/50 rounded-full animate-spin shrink-0" />
        )}
        {query && !loading && (
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setQuery("")}
            className="text-white/20 hover:text-white/50 shrink-0"
          >
            <X size={16} />
          </button>
        )}
        {!open && !query && (
          <kbd className="text-[10px] font-mono text-white/15 shrink-0">&#8984;K</kbd>
        )}
      </div>
    </div>
  );
}
