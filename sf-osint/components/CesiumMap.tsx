"use client";

import { useEffect, useRef, useCallback } from "react";
import { Hypothesis, CameraInfo, RoadSegment } from "@/lib/types";

export interface BBox {
  south: number; west: number; north: number; east: number;
}

interface CesiumMapProps {
  hypotheses: Hypothesis[];
  cameras: CameraInfo[];
  roads: RoadSegment[];
  selectedHypothesis: string | null;
  onSelectHypothesis: (id: string | null) => void;
  onCameraMove?: (lat: number, lng: number, alt: number) => void;
  flyToTarget?: { lat: number; lng: number } | null;
  bboxDrawing: boolean;
  bbox: BBox | null;
  onBBoxDrawn: (bbox: BBox) => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  critical: "#ef4444",
  high: "#f97316",
  medium: "#eab308",
  low: "#06b6d4",
};

const MIN_HEIGHT = 50;
const MAX_HEIGHT = 80000;
const MAX_PITCH = -0.05;

export default function CesiumMap({
  hypotheses, cameras, roads, selectedHypothesis, onSelectHypothesis,
  onCameraMove, flyToTarget, bboxDrawing, bbox, onBBoxDrawn,
}: CesiumMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const entityMapRef = useRef<Map<string, any>>(new Map());
  const carEntitiesRef = useRef<any[]>([]);
  const animFrameRef = useRef<number | null>(null);
  const cesiumRef = useRef<any>(null);
  const bboxCorner1Ref = useRef<{ lat: number; lng: number } | null>(null);
  const bboxDrawingRef = useRef(false);

  // Keep ref in sync with prop
  useEffect(() => {
    bboxDrawingRef.current = bboxDrawing;
    if (!bboxDrawing) bboxCorner1Ref.current = null;
  }, [bboxDrawing]);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      (window as any).CESIUM_BASE_URL = "https://cesium.com/downloads/cesiumjs/releases/1.125/Build/Cesium/";

      const Cesium = await import("cesium");
      if (cancelled) return;
      cesiumRef.current = Cesium;

      Cesium.Ion.defaultAccessToken = process.env.NEXT_PUBLIC_CESIUM_TOKEN || "";
      if (!containerRef.current) return;

      const viewer = new Cesium.Viewer(containerRef.current, {
        baseLayerPicker: false, geocoder: false, homeButton: false,
        sceneModePicker: false, navigationHelpButton: false,
        animation: false, timeline: false, fullscreenButton: false,
        selectionIndicator: false, infoBox: false,
        creditContainer: document.createElement("div"),
        baseLayer: false, terrain: undefined as any,
      });

      viewer.imageryLayers.removeAll();
      viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#08080c");
      viewer.scene.globe.show = false;
      if (viewer.scene.skyBox) viewer.scene.skyBox.show = false;
      if (viewer.scene.sun) viewer.scene.sun.show = false;
      if (viewer.scene.moon) viewer.scene.moon.show = false;
      if (viewer.scene.skyAtmosphere) viewer.scene.skyAtmosphere.show = false;

      // ── Camera controls ──
      // Keep Cesium defaults: left drag = orbit, right drag = zoom, middle = pan
      // Just constrain the result so you can't look at sky
      const controller = viewer.scene.screenSpaceCameraController;
      controller.minimumZoomDistance = MIN_HEIGHT;
      controller.maximumZoomDistance = MAX_HEIGHT;
      controller.enableLook = false; // disable free-look (prevents flipping)

      // Pitch/roll constraint every frame
      viewer.scene.preRender.addEventListener(() => {
        if (viewer.camera.pitch > MAX_PITCH) {
          viewer.camera.setView({
            orientation: { heading: viewer.camera.heading, pitch: MAX_PITCH, roll: 0 },
          });
        }
        if (Math.abs(viewer.camera.roll) > 0.01) {
          viewer.camera.setView({
            orientation: { heading: viewer.camera.heading, pitch: viewer.camera.pitch, roll: 0 },
          });
        }
        // Height clamp
        try {
          const carto = Cesium.Cartographic.fromCartesian(viewer.camera.position);
          if (carto.height < MIN_HEIGHT) {
            viewer.camera.setView({
              destination: Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, MIN_HEIGHT),
            });
          }
        } catch {}
      });

      // Google 3D Tiles
      const googleKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || "";
      try {
        const tileset = await Cesium.Cesium3DTileset.fromUrl(
          `https://tile.googleapis.com/v1/3dtiles/root.json?key=${googleKey}`
        );
        viewer.scene.primitives.add(tileset);
        console.log("[Cesium] Google 3D Tiles loaded");
      } catch (e) {
        console.warn("[Cesium] Google 3D Tiles failed, falling back to OSM:", e);
        viewer.scene.globe.show = true;
        viewer.scene.globe.enableLighting = false;
        viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#111118");
        try {
          const t = await Cesium.Cesium3DTileset.fromIonAssetId(96188);
          viewer.scene.primitives.add(t);
          t.style = new Cesium.Cesium3DTileStyle({ color: "color('#1e1e2e', 0.9)" });
        } catch {}
      }

      // Initial view
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(-122.3886, 37.7604, 250),
        orientation: { heading: Cesium.Math.toRadians(10), pitch: Cesium.Math.toRadians(-25), roll: 0 },
      });

      // HUD coordinate tracking
      viewer.camera.changed.addEventListener(() => {
        if (!onCameraMove) return;
        try {
          const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
          onCameraMove(Cesium.Math.toDegrees(c.latitude), Cesium.Math.toDegrees(c.longitude), c.height);
        } catch {}
      });
      if (onCameraMove) {
        try {
          const c = Cesium.Cartographic.fromCartesian(viewer.camera.position);
          onCameraMove(Cesium.Math.toDegrees(c.latitude), Cesium.Math.toDegrees(c.longitude), c.height);
        } catch {}
      }

      // Helper: pick lat/lng from screen position
      function pickLatLng(position: any): { lat: number; lng: number } | null {
        const ray = viewer.camera.getPickRay(position);
        if (!ray) return null;
        const cartesian = viewer.scene.globe?.pick(ray, viewer.scene) ||
          viewer.camera.pickEllipsoid(position, Cesium.Ellipsoid.WGS84);
        if (!cartesian) return null;
        const c = Cesium.Cartographic.fromCartesian(cartesian);
        return { lat: Cesium.Math.toDegrees(c.latitude), lng: Cesium.Math.toDegrees(c.longitude) };
      }

      // Click handler
      const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
      handler.setInputAction((click: any) => {
        // Bbox drawing mode
        if (bboxDrawingRef.current) {
          const ll = pickLatLng(click.position);
          if (!ll) return;

          if (!bboxCorner1Ref.current) {
            bboxCorner1Ref.current = ll;
          } else {
            const c1 = bboxCorner1Ref.current;
            const c2 = ll;
            onBBoxDrawn({
              south: Math.min(c1.lat, c2.lat),
              west: Math.min(c1.lng, c2.lng),
              north: Math.max(c1.lat, c2.lat),
              east: Math.max(c1.lng, c2.lng),
            });
            bboxCorner1Ref.current = null;
          }
          return;
        }

        // Normal: select hypothesis
        const picked = viewer.scene.pick(click.position);
        if (Cesium.defined(picked) && picked.id?.hypId) {
          onSelectHypothesis(picked.id.hypId);
        }
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

      viewerRef.current = viewer;
    }

    init();

    return () => {
      cancelled = true;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (viewerRef.current && !viewerRef.current.isDestroyed()) {
        viewerRef.current.destroy();
      }
    };
  }, []);

  // ── Bbox rectangle rendering ──
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    const existing = viewer.entities.getById("bbox-rect");
    if (existing) viewer.entities.remove(existing);

    if (bbox) {
      viewer.entities.add({
        id: "bbox-rect",
        rectangle: {
          coordinates: Cesium.Rectangle.fromDegrees(bbox.west, bbox.south, bbox.east, bbox.north),
          material: Cesium.Color.fromCssColorString("rgba(34, 197, 94, 0.08)"),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString("rgba(34, 197, 94, 0.6)"),
          outlineWidth: 2,
          height: 0,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
        },
      });
    }
  }, [bbox]);

  // ── Incident markers ──
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    const existingIds = new Set(entityMapRef.current.keys());
    const currentIds = new Set(hypotheses.map((h) => h.id));

    for (const id of existingIds) {
      if (!currentIds.has(id)) {
        const e = entityMapRef.current.get(id);
        if (e) viewer.entities.remove(e);
        entityMapRef.current.delete(id);
      }
    }

    for (const hyp of hypotheses) {
      const color = Cesium.Color.fromCssColorString(SEVERITY_COLORS[hyp.severity] || "#06b6d4");
      const isSelected = hyp.id === selectedHypothesis;
      // Ring thickness = confidence (thicker = more confident)
      const outlineWidth = Math.max(2, Math.round(hyp.confidence * 6));
      // Core size: severity-based
      const corePx = hyp.severity === "critical" ? 10 : hyp.severity === "high" ? 8 : 6;
      const glowColor = color.withAlpha(0.25);

      if (entityMapRef.current.has(hyp.id)) {
        const e = entityMapRef.current.get(hyp.id);
        e.position = Cesium.Cartesian3.fromDegrees(hyp.lng, hyp.lat, 50);
        // Inner glyph
        e.point.color = isSelected ? Cesium.Color.WHITE : color;
        e.point.outlineColor = isSelected ? color : glowColor;
        e.point.outlineWidth = isSelected ? outlineWidth + 2 : outlineWidth;
        e.point.pixelSize = isSelected ? corePx + 4 : corePx;
        // Label only when selected
        e.label.show = isSelected;
        if (isSelected) {
          e.label.text = `${hyp.type.replace("_", " ").toUpperCase()}\n${hyp.locationLabel}`;
        }
      } else {
        const e = viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(hyp.lng, hyp.lat, 50),
          point: {
            pixelSize: isSelected ? corePx + 4 : corePx,
            color: isSelected ? Cesium.Color.WHITE : color,
            outlineColor: isSelected ? color : glowColor,
            outlineWidth: isSelected ? outlineWidth + 2 : outlineWidth,
            heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            show: isSelected,
            text: isSelected ? `${hyp.type.replace("_", " ").toUpperCase()}\n${hyp.locationLabel}` : "",
            font: "10px monospace",
            fillColor: Cesium.Color.fromCssColorString("rgba(255,255,255,0.8)"),
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -(corePx + outlineWidth + 6)),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
            backgroundColor: Cesium.Color.fromCssColorString("rgba(0,0,0,0.6)"),
            showBackground: true,
            backgroundPadding: new Cesium.Cartesian2(6, 4),
          },
        });
        (e as any).hypId = hyp.id;
        entityMapRef.current.set(hyp.id, e);
      }
    }
  }, [hypotheses, selectedHypothesis]);

  // ── Cars ──
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    for (const car of carEntitiesRef.current) viewer.entities.remove(car);
    carEntitiesRef.current = [];

    for (const road of roads) {
      const pts = road.polyline;
      if (pts.length < 2) continue;
      for (let i = 0; i < (road.carCount || 5); i++) {
        const t = (i + Math.random() * 0.5) / (road.carCount || 5);
        const si = Math.min(Math.floor(t * (pts.length - 1)), pts.length - 2);
        const st = (t * (pts.length - 1)) - si;
        const lng = pts[si][0] + (pts[si + 1][0] - pts[si][0]) * st;
        const lat = pts[si][1] + (pts[si + 1][1] - pts[si][1]) * st;
        const sr = road.currentSpeed / road.freeFlowSpeed;
        const cc = sr > 0.7 ? "#4ade80" : sr > 0.4 ? "#fbbf24" : "#ef4444";
        const car = viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(lng, lat, 2),
          box: { dimensions: new Cesium.Cartesian3(4, 2, 1.5), material: Cesium.Color.fromCssColorString(cc), heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND },
        });
        (car as any)._roadId = road.id;
        (car as any)._t = t;
        (car as any)._speed = road.currentSpeed;
        carEntitiesRef.current.push(car);
      }
    }

    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    let lastTime = performance.now();
    function animate() {
      if (!viewerRef.current || viewerRef.current.isDestroyed()) return;
      const now = performance.now();
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      const C = cesiumRef.current;
      if (!C) return;
      for (const car of carEntitiesRef.current) {
        const road = roads.find((r) => r.id === (car as any)._roadId);
        if (!road) continue;
        const td = ((car as any)._speed || road.currentSpeed) / 3600 * dt * 0.3;
        let t = ((car as any)._t + td) % 1.0;
        (car as any)._t = t;
        (car as any)._speed = road.currentSpeed;
        const pts = road.polyline;
        const si = Math.min(Math.floor(t * (pts.length - 1)), pts.length - 2);
        const st = (t * (pts.length - 1)) - si;
        car.position = C.Cartesian3.fromDegrees(
          pts[si][0] + (pts[si + 1][0] - pts[si][0]) * st,
          pts[si][1] + (pts[si + 1][1] - pts[si][1]) * st, 2
        );
      }
      animFrameRef.current = requestAnimationFrame(animate);
    }
    animFrameRef.current = requestAnimationFrame(animate);
  }, [roads]);

  // Fly to selected hypothesis
  useEffect(() => {
    const viewer = viewerRef.current; const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed() || !selectedHypothesis) return;
    const hyp = hypotheses.find((h) => h.id === selectedHypothesis);
    if (!hyp) return;
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(hyp.lng, hyp.lat, 1500),
      orientation: { heading: Cesium.Math.toRadians(20), pitch: Cesium.Math.toRadians(-40), roll: 0 },
      duration: 1.5,
    });
  }, [selectedHypothesis]);

  // Fly to search target
  useEffect(() => {
    const viewer = viewerRef.current; const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed() || !flyToTarget) return;
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(flyToTarget.lng, flyToTarget.lat, 800),
      orientation: { heading: Cesium.Math.toRadians(20), pitch: Cesium.Math.toRadians(-35), roll: 0 },
      duration: 2.0,
    });
  }, [flyToTarget]);

  // Camera markers
  useEffect(() => {
    const viewer = viewerRef.current; const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;
    const toRemove = Array.from(viewer.entities.values).filter((e: any) => e._isCam);
    for (const e of toRemove) viewer.entities.remove(e);
    for (const cam of cameras) {
      const e = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(cam.lng, cam.lat, 30),
        point: {
          pixelSize: 5,
          color: cam.lastFetched ? Cesium.Color.fromCssColorString("#22d3ee") : Cesium.Color.fromCssColorString("#334155"),
          outlineColor: Cesium.Color.fromCssColorString("#0e7490"), outlineWidth: 1,
          heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      (e as any)._isCam = true;
    }
  }, [cameras]);

  // Zoom helpers
  const zoomIn = useCallback(() => {
    const v = viewerRef.current; const C = cesiumRef.current;
    if (!v || !C || v.isDestroyed()) return;
    const c = C.Cartographic.fromCartesian(v.camera.position);
    v.camera.flyTo({
      destination: C.Cartesian3.fromRadians(c.longitude, c.latitude, Math.max(MIN_HEIGHT, c.height * 0.5)),
      orientation: { heading: v.camera.heading, pitch: v.camera.pitch, roll: 0 },
      duration: 0.4,
    });
  }, []);

  const zoomOut = useCallback(() => {
    const v = viewerRef.current; const C = cesiumRef.current;
    if (!v || !C || v.isDestroyed()) return;
    const c = C.Cartographic.fromCartesian(v.camera.position);
    v.camera.flyTo({
      destination: C.Cartesian3.fromRadians(c.longitude, c.latitude, Math.min(MAX_HEIGHT, c.height * 2)),
      orientation: { heading: v.camera.heading, pitch: v.camera.pitch, roll: 0 },
      duration: 0.4,
    });
  }, []);

  const resetView = useCallback(() => {
    const v = viewerRef.current; const C = cesiumRef.current;
    if (!v || !C || v.isDestroyed()) return;
    v.camera.flyTo({
      destination: C.Cartesian3.fromDegrees(-122.3886, 37.7604, 250),
      orientation: { heading: C.Math.toRadians(10), pitch: C.Math.toRadians(-25), roll: 0 },
      duration: 1.5,
    });
  }, []);

  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      if (!e.metaKey) return;
      if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomIn(); }
      else if (e.key === "-") { e.preventDefault(); zoomOut(); }
      else if (e.key === "0") { e.preventDefault(); resetView(); }
    }
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, [zoomIn, zoomOut, resetView]);

  return (
    <div className="w-full h-full relative">
      <div ref={containerRef} className={`w-full h-full ${bboxDrawing ? "cursor-crosshair" : ""}`} />
      <div className="absolute bottom-6 left-6 flex flex-col gap-1 z-30 pointer-events-auto">
        <button onClick={zoomIn} className="w-7 h-7 flex items-center justify-center bg-black/50 border border-white/[0.08] rounded text-white/40 hover:text-white/70 hover:border-white/20 transition-colors font-mono text-sm backdrop-blur-sm" title="Zoom in (Cmd +)">+</button>
        <button onClick={zoomOut} className="w-7 h-7 flex items-center justify-center bg-black/50 border border-white/[0.08] rounded text-white/40 hover:text-white/70 hover:border-white/20 transition-colors font-mono text-sm backdrop-blur-sm" title="Zoom out (Cmd -)">-</button>
        <button onClick={resetView} className="w-7 h-7 flex items-center justify-center bg-black/50 border border-white/[0.08] rounded text-white/40 hover:text-white/70 hover:border-white/20 transition-colors font-mono text-[9px] backdrop-blur-sm mt-1" title="Reset view (Cmd 0)">SF</button>
      </div>
    </div>
  );
}
