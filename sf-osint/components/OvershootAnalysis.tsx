"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Brain, Zap, AlertTriangle } from "lucide-react";

interface OvershootResult {
  trafficDensity: string;
  incidents: Array<{ type: string; description: string; severity: string }>;
  weather?: string;
  vehicleCount?: number;
  vehicleTypes?: { cars?: number; trucks?: number; buses?: number; emergency?: number };
  pedestrianCount?: number;
  roadCondition?: string;
  visibility?: string;
  queueLength?: string;
  timestamp: string;
  latencyMs: number;
}

interface OvershootAnalysisProps {
  streamUrl: string | undefined;
  cameraId: string;
  cameraName: string;
  cameraLat: number;
  cameraLng: number;
  active: boolean;
}

const SEVERITY_COLORS: Record<string, string> = {
  critical: "text-red-400",
  high: "text-orange-400",
  medium: "text-amber-400",
  low: "text-cyan-400",
};

export default function OvershootAnalysis({ streamUrl, cameraId, cameraName, cameraLat, cameraLng, active }: OvershootAnalysisProps) {
  const [result, setResult] = useState<OvershootResult | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const visionRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const lastAlertSentRef = useRef<number>(0);
  const ALERT_DEBOUNCE_MS = 30_000;

  const stop = useCallback(async () => {
    if (visionRef.current) {
      try {
        await visionRef.current.stop();
      } catch {}
      visionRef.current = null;
    }
    setConnected(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!active || !streamUrl) {
      stop();
      return;
    }

    const apiKey: string | undefined = process.env.NEXT_PUBLIC_OVERSHOOT_API_KEY;
    if (!apiKey) {
      setError("No OVERSHOOT_API_KEY");
      return;
    }
    const key: string = apiKey;

    let cancelled = false;

    async function startVision() {
      try {
        const { RealtimeVision } = await import("overshoot");

        if (cancelled) return;

        const vision = new RealtimeVision({
          apiKey: key,
          source: { type: "hls", url: streamUrl! },
          model: "google/gemini-2.0-flash",
          mode: "frame",
          frameProcessing: {
            interval_seconds: 2,
          },
          prompt: `You are a traffic camera analyst monitoring "${cameraName}" in San Francisco. Extract ALL observable data from each frame and return JSON:
{
  "trafficDensity": "empty"|"light"|"moderate"|"heavy"|"gridlock",
  "incidents": [{"type": "accident"|"congestion"|"construction"|"fire"|"medical"|"police"|"hazard"|"other", "description": "brief", "severity": "low"|"medium"|"high"|"critical"}],
  "weather": "clear"|"foggy"|"rainy"|"cloudy"|"night",
  "vehicleCount": number,
  "vehicleTypes": {"cars": number, "trucks": number, "buses": number, "emergency": number},
  "pedestrianCount": number,
  "roadCondition": "dry"|"wet"|"debris",
  "visibility": "clear"|"reduced"|"poor",
  "queueLength": "none"|"short"|"medium"|"long"
}
Count all visible vehicles accurately. Report emergency vehicles (police, fire, ambulance). Only report incidents you can clearly see.`,
          outputSchema: {
            type: "object",
            properties: {
              trafficDensity: { type: "string", enum: ["empty", "light", "moderate", "heavy", "gridlock"] },
              incidents: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    type: { type: "string" },
                    description: { type: "string" },
                    severity: { type: "string", enum: ["low", "medium", "high", "critical"] },
                  },
                },
              },
              weather: { type: "string" },
              vehicleCount: { type: "number" },
              vehicleTypes: {
                type: "object",
                properties: {
                  cars: { type: "number" },
                  trucks: { type: "number" },
                  buses: { type: "number" },
                  emergency: { type: "number" },
                },
              },
              pedestrianCount: { type: "number" },
              roadCondition: { type: "string" },
              visibility: { type: "string" },
              queueLength: { type: "string" },
            },
          },
          onResult: (res) => {
            if (!mountedRef.current || cancelled) return;
            try {
              const parsed = typeof res.result === "string" ? JSON.parse(res.result) : res.result;
              const analysisResult: OvershootResult = {
                trafficDensity: parsed.trafficDensity || "moderate",
                incidents: parsed.incidents || [],
                weather: parsed.weather,
                vehicleCount: parsed.vehicleCount,
                vehicleTypes: parsed.vehicleTypes,
                pedestrianCount: parsed.pedestrianCount,
                roadCondition: parsed.roadCondition,
                visibility: parsed.visibility,
                queueLength: parsed.queueLength,
                timestamp: new Date().toISOString(),
                latencyMs: res.total_latency_ms || 0,
              };
              setResult(analysisResult);
              setConnected(true);
              setError(null);

              // Feed results back to the server for hypothesis/traffic integration
              fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  cameraId,
                  cameraName,
                  lat: cameraLat,
                  lng: cameraLng,
                  trafficDensity: analysisResult.trafficDensity,
                  incidents: analysisResult.incidents,
                  weather: analysisResult.weather,
                  vehicleCount: analysisResult.vehicleCount,
                }),
              }).catch(() => {}); // fire-and-forget

              // POST incidents to the hypothesis alert pipeline (debounced, only when incidents exist)
              if (
                analysisResult.incidents.length > 0 &&
                Date.now() - lastAlertSentRef.current >= ALERT_DEBOUNCE_MS
              ) {
                lastAlertSentRef.current = Date.now();
                fetch("/api/overshoot-alert", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    cameraId,
                    cameraName,
                    lat: cameraLat,
                    lng: cameraLng,
                    incidents: analysisResult.incidents,
                    trafficDensity: analysisResult.trafficDensity,
                  }),
                }).catch(() => {}); // fire-and-forget
              }
            } catch {
              // Couldn't parse — ignore
            }
          },
          onError: (err) => {
            if (!mountedRef.current || cancelled) return;
            console.error("[Overshoot]", err);
            setError(err.message || "Connection error");
            setConnected(false);
          },
        });

        if (cancelled) return;
        visionRef.current = vision;
        await vision.start();
        if (mountedRef.current && !cancelled) setConnected(true);
      } catch (e: any) {
        if (!mountedRef.current || cancelled) return;
        console.error("[Overshoot] Init error:", e);
        setError(e.message || "Failed to start");
      }
    }

    startVision();

    return () => {
      cancelled = true;
      stop();
    };
  }, [active, streamUrl, cameraName, stop]);

  if (!streamUrl || !process.env.NEXT_PUBLIC_OVERSHOOT_API_KEY) return null;

  return (
    <div className="border-t border-white/[0.06] px-3 py-2">
      {/* Header */}
      <div className="flex items-center gap-1.5 mb-1.5">
        <Brain size={10} className={connected ? "text-violet-400/70" : "text-white/20"} />
        <span className="text-[8px] font-mono text-white/30 tracking-wider uppercase">
          Overshoot AI
        </span>
        {connected ? (
          <div className="flex items-center gap-1 ml-auto">
            <div className="w-1 h-1 rounded-full bg-violet-400/70 pulse-dot" />
            <span className="text-[7px] font-mono text-violet-400/50">LIVE</span>
            {result && (
              <span className="text-[7px] font-mono text-white/15 tabular-nums">
                {result.latencyMs}ms
              </span>
            )}
          </div>
        ) : error ? (
          <span className="text-[7px] font-mono text-red-400/50 ml-auto">{error}</span>
        ) : (
          <span className="text-[7px] font-mono text-white/15 ml-auto animate-pulse">connecting...</span>
        )}
      </div>

      {/* Results */}
      {result && (
        <div className="space-y-1.5">
          {/* Row 1: Traffic + Vehicles + Weather */}
          <div className="flex items-center gap-3 text-[9px] font-mono text-white/35">
            <span>
              Traffic:{" "}
              <span className={
                result.trafficDensity === "heavy" || result.trafficDensity === "gridlock"
                  ? "text-red-400/70"
                  : result.trafficDensity === "moderate"
                  ? "text-amber-400/70"
                  : "text-emerald-400/60"
              }>
                {result.trafficDensity}
              </span>
            </span>
            {result.vehicleCount !== undefined && (
              <span>Veh: <span className="text-white/50 tabular-nums">{result.vehicleCount}</span></span>
            )}
            {result.weather && (
              <span className="text-white/45">{result.weather}</span>
            )}
          </div>
          {/* Row 2: Vehicle breakdown + pedestrians */}
          {(result.vehicleTypes || result.pedestrianCount !== undefined) && (
            <div className="flex items-center gap-2 text-[8px] font-mono text-white/25 flex-wrap">
              {result.vehicleTypes?.cars !== undefined && <span>Cars: <span className="text-white/40 tabular-nums">{result.vehicleTypes.cars}</span></span>}
              {result.vehicleTypes?.trucks !== undefined && result.vehicleTypes.trucks > 0 && <span>Trucks: <span className="text-white/40 tabular-nums">{result.vehicleTypes.trucks}</span></span>}
              {result.vehicleTypes?.buses !== undefined && result.vehicleTypes.buses > 0 && <span>Buses: <span className="text-white/40 tabular-nums">{result.vehicleTypes.buses}</span></span>}
              {result.vehicleTypes?.emergency !== undefined && result.vehicleTypes.emergency > 0 && <span className="text-red-400/60">Emergency: <span className="tabular-nums">{result.vehicleTypes.emergency}</span></span>}
              {result.pedestrianCount !== undefined && result.pedestrianCount > 0 && <span>Peds: <span className="text-white/40 tabular-nums">{result.pedestrianCount}</span></span>}
            </div>
          )}
          {/* Row 3: Road conditions */}
          {(result.roadCondition || result.visibility || result.queueLength) && (
            <div className="flex items-center gap-2 text-[8px] font-mono text-white/25">
              {result.roadCondition && result.roadCondition !== "dry" && <span className="text-amber-400/50">Road: {result.roadCondition}</span>}
              {result.visibility && result.visibility !== "clear" && <span className="text-amber-400/50">Vis: {result.visibility}</span>}
              {result.queueLength && result.queueLength !== "none" && <span>Queue: <span className="text-amber-400/50">{result.queueLength}</span></span>}
            </div>
          )}
          {/* Incidents */}
          {result.incidents.length > 0 && (
            <div className="space-y-0.5">
              {result.incidents.map((inc, i) => (
                <div key={i} className="flex items-center gap-1.5 text-[8px] font-mono">
                  <AlertTriangle size={8} className={SEVERITY_COLORS[inc.severity] || "text-white/30"} />
                  <span className={`uppercase tracking-wider ${SEVERITY_COLORS[inc.severity] || "text-white/30"}`}>
                    {inc.type}
                  </span>
                  <span className="text-white/25">{inc.description}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
