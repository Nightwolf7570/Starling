"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import HypothesisPanel from "@/components/HypothesisPanel";
import ScannerFeed from "@/components/ScannerFeed";
import SitrepPanel from "@/components/SitrepPanel";
import StatusBar from "@/components/StatusBar";
import HudOverlay from "@/components/HudOverlay";
import SearchBar from "@/components/SearchBar";
import TimeScrubber from "@/components/TimeScrubber";
import BoundingBoxControl from "@/components/BoundingBox";
import type { BBox } from "@/components/CesiumMap";
import { Hypothesis, ScannerTranscript, FeedStatus, CameraInfo, RoadSegment, IncidentType } from "@/lib/types";
import { Zap } from "lucide-react";

const CesiumMap = dynamic(() => import("@/components/CesiumMap"), { ssr: false });

type RightTab = "sitrep" | "hypotheses" | "feeds";

const FILTER_TYPES: { label: string; value: IncidentType | "all" }[] = [
  { label: "All", value: "all" },
  { label: "Accident", value: "accident" },
  { label: "Congestion", value: "congestion" },
  { label: "Closure", value: "road_closure" },
  { label: "Medical", value: "medical" },
  { label: "Fire", value: "fire" },
  { label: "Hazard", value: "hazard" },
  { label: "Police", value: "police" },
  { label: "Construction", value: "construction" },
];

export default function Home() {
  const [hypotheses, setHypotheses] = useState<Hypothesis[]>([]);
  const [transcripts, setTranscripts] = useState<ScannerTranscript[]>([]);
  const [cameras, setCameras] = useState<CameraInfo[]>([]);
  const [roads, setRoads] = useState<RoadSegment[]>([]);
  const [feedStatus, setFeedStatus] = useState<FeedStatus>({
    cameras: { active: 0, total: 0 },
    fiveEleven: "ok",
    scanner: "offline",
    activeHypotheses: 0,
  });
  const [selectedHypothesis, setSelectedHypothesis] = useState<string | null>(null);
  const [cameraPos, setCameraPos] = useState({ lat: 37.7604, lng: -122.3886, alt: 250 });
  const [flyToTarget, setFlyToTarget] = useState<{ lat: number; lng: number } | null>(null);
  const [bbox, setBbox] = useState<BBox | null>(null);
  const [bboxDrawing, setBboxDrawing] = useState(false);
  const [activeTab, setActiveTab] = useState<RightTab>("hypotheses");
  const [typeFilter, setTypeFilter] = useState<IncidentType | "all">("all");

  // SSE connection
  useEffect(() => {
    const es = new EventSource("/api/stream");
    es.addEventListener("init", (e) => {
      const data = JSON.parse(e.data);
      setHypotheses(data.hypotheses || []);
      setTranscripts(data.transcripts || []);
      setFeedStatus(data.feedStatus);
    });
    es.addEventListener("hypothesis:new", (e) => {
      const hyp = JSON.parse(e.data);
      setHypotheses((prev) => [...prev.filter((h) => h.id !== hyp.id), hyp].sort((a, b) => b.confidence - a.confidence));
    });
    es.addEventListener("hypothesis:update", (e) => {
      const hyp = JSON.parse(e.data);
      setHypotheses((prev) => prev.map((h) => (h.id === hyp.id ? hyp : h)).sort((a, b) => b.confidence - a.confidence));
    });
    es.addEventListener("hypothesis:cleared", (e) => {
      const hyp = JSON.parse(e.data);
      setHypotheses((prev) => prev.filter((h) => h.id !== hyp.id));
    });
    es.addEventListener("scanner:transcript", (e) => {
      const t = JSON.parse(e.data);
      setTranscripts((prev) => [...prev.slice(-19), t]);
    });
    return () => es.close();
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [camRes, roadRes] = await Promise.all([fetch("/api/cameras"), fetch("/api/traffic")]);
        setCameras((await camRes.json()).cameras || []);
        setRoads((await roadRes.json()).roads || []);
      } catch {}
    };
    fetchData();
    const iv = setInterval(fetchData, 15000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    const poll = async () => {
      try {
        const data = await (await fetch("/api/incidents")).json();
        setFeedStatus(data.feedStatus);
        if (data.hypotheses?.length > 0) setHypotheses(data.hypotheses);
      } catch {}
    };
    const iv = setInterval(poll, 10000);
    return () => clearInterval(iv);
  }, []);

  // Filter by bounding box and type
  const filteredHypotheses = useMemo(() => {
    let filtered = hypotheses;
    if (bbox) {
      filtered = filtered.filter(
        (h) => h.lat >= bbox.south && h.lat <= bbox.north && h.lng >= bbox.west && h.lng <= bbox.east
      );
    }
    if (typeFilter !== "all") {
      filtered = filtered.filter((h) => h.type === typeFilter);
    }
    return filtered;
  }, [hypotheses, bbox, typeFilter]);

  const handleCameraMove = useCallback((lat: number, lng: number, alt: number) => {
    setCameraPos({ lat, lng, alt });
  }, []);

  const handleBBoxDrawn = useCallback((b: BBox) => {
    setBbox(b);
    setBboxDrawing(false);
  }, []);

  const TABS: { key: RightTab; label: string }[] = [
    { key: "sitrep", label: "SITREP" },
    { key: "hypotheses", label: "QUEUE" },
    { key: "feeds", label: "FEEDS" },
  ];

  return (
    <div className="h-screen w-screen flex flex-col bg-[#060608] text-white overflow-hidden">
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-black/40 border-b border-white/[0.06] z-30 relative">
        <div className="flex items-center gap-3">
          <h1 className="text-[11px] font-mono tracking-[0.2em] uppercase text-white/60">
            SF OSINT <span className="text-white/25">Fusion Center</span>
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <BoundingBoxControl
            bbox={bbox}
            drawing={bboxDrawing}
            onStartDraw={() => setBboxDrawing(true)}
            onClear={() => { setBbox(null); setBboxDrawing(false); }}
            onSetRadius={(b) => { setBbox(b); setBboxDrawing(false); }}
            centerLat={cameraPos.lat}
            centerLng={cameraPos.lng}
          />
          <button
            onClick={async () => { await fetch("/api/seed", { method: "POST" }); }}
            className="flex items-center gap-1 px-2 py-0.5 border border-white/[0.08] rounded-sm text-[9px] font-mono text-white/30 hover:text-white/60 hover:border-white/20 transition-colors tracking-wider"
          >
            <Zap size={9} />
            SEED
          </button>
        </div>
      </div>

      {/* Time scrubber */}
      <TimeScrubber />

      {/* Main */}
      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 relative">
          <CesiumMap
            hypotheses={filteredHypotheses}
            cameras={cameras}
            roads={roads}
            selectedHypothesis={selectedHypothesis}
            onSelectHypothesis={setSelectedHypothesis}
            onCameraMove={handleCameraMove}
            flyToTarget={flyToTarget}
            bboxDrawing={bboxDrawing}
            bbox={bbox}
            onBBoxDrawn={handleBBoxDrawn}
          />
          <HudOverlay
            cameraLat={cameraPos.lat}
            cameraLng={cameraPos.lng}
            cameraAlt={cameraPos.alt}
            feedStatus={feedStatus}
            activeCount={filteredHypotheses.length}
          />
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30">
            <SearchBar onFlyTo={(lat, lng) => setFlyToTarget({ lat, lng })} />
          </div>
        </div>

        {/* Right rail with tabs */}
        <div className="w-80 flex flex-col bg-[#060608]/90 backdrop-blur-xl border-l border-white/[0.06] z-20 relative">
          {/* Tab bar */}
          <div className="flex border-b border-white/[0.06]">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex-1 py-2.5 text-[9px] font-mono tracking-[0.15em] transition-colors ${
                  activeTab === tab.key
                    ? "text-white/80 border-b-2 border-white/40"
                    : "text-white/25 hover:text-white/40"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Filter chips (only on hypotheses tab) */}
          {activeTab === "hypotheses" && (
            <div className="px-3 py-2 border-b border-white/[0.06] flex flex-wrap gap-1">
              {FILTER_TYPES.map((f) => (
                <button
                  key={f.value}
                  onClick={() => setTypeFilter(f.value)}
                  className={`px-2 py-0.5 text-[8px] font-mono tracking-wider rounded-full transition-colors ${
                    typeFilter === f.value
                      ? "bg-white/10 text-white/80"
                      : "text-white/25 hover:text-white/40 bg-white/[0.02]"
                  }`}
                >
                  {f.label.toUpperCase()}
                </button>
              ))}
            </div>
          )}

          {/* Tab content */}
          <div className="flex-1 overflow-hidden">
            {activeTab === "sitrep" && <SitrepPanel hypotheses={filteredHypotheses} />}
            {activeTab === "hypotheses" && (
              <HypothesisPanel
                hypotheses={filteredHypotheses}
                selectedId={selectedHypothesis}
                onSelect={setSelectedHypothesis}
              />
            )}
            {activeTab === "feeds" && <ScannerFeed transcripts={transcripts} />}
          </div>
        </div>
      </div>

      <div className="z-30 relative">
        <StatusBar status={feedStatus} />
      </div>
    </div>
  );
}
