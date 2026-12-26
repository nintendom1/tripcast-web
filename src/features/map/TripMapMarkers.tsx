import { useEffect, useRef } from "react";
import maplibregl, { Marker } from "maplibre-gl";
import type { CheckpointMapPin } from "../../convex/tripcastApi";
import { circlePolygon } from "./circlePolygon";
import type { TravelerDotStatus } from "./travelerDotStatus";

export function CheckpointMarkers({
  map,
  checkpoints,
  onCheckpointClick,
}: {
  map: maplibregl.Map | null;
  checkpoints: CheckpointMapPin[];
  onCheckpointClick: (checkpoint: CheckpointMapPin) => void;
}) {
  const markersRef = useRef<Marker[]>([]);
  const onClickRef = useRef(onCheckpointClick);
  onClickRef.current = onCheckpointClick;

  useEffect(() => {
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = checkpoints.filter((cp) => cp.lat !== undefined && cp.lon !== undefined).map((checkpoint) => {
      const marker = new maplibregl.Marker({ color: "#d92332" })
        .setLngLat([checkpoint.lon!, checkpoint.lat!])
        .addTo(map);

      const el = marker.getElement();
      el.style.cursor = "pointer";
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onClickRef.current(checkpoint);
      });

      return marker;
    });

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
    };
  // onCheckpointClick intentionally omitted — kept fresh via onClickRef

  }, [map, checkpoints]);

  return null;
}

export function AccuracyCircle({
  map,
  position,
  isVisible,
  color,
}: {
  map: maplibregl.Map | null;
  position: { lat: number; lon: number; accuracy?: number } | null;
  isVisible: boolean;
  color: string;
}) {
  useEffect(() => {
    if (!map) return;

    const isStyleReady = () => map.isStyleLoaded() === true;
    const removeAccuracyCircle = () => {
      if (!isStyleReady()) return;
      if (map.getLayer("accuracy-circle-fill")) map.removeLayer("accuracy-circle-fill");
      if (map.getLayer("accuracy-circle-stroke")) map.removeLayer("accuracy-circle-stroke");
      if (map.getSource("accuracy-circle")) map.removeSource("accuracy-circle");
    };

    const syncAccuracyCircle = () => {
      if (!position || !position.accuracy || !isVisible) {
        removeAccuracyCircle();
        return;
      }

      if (!isStyleReady()) return;

      const geojson = circlePolygon(position.lat, position.lon, position.accuracy);
      const source = map.getSource("accuracy-circle") as maplibregl.GeoJSONSource | undefined;

      if (source) {
        if (typeof source.setData === "function") {
          source.setData(geojson);
        }
        if (typeof map.setPaintProperty === "function") {
          if (map.getLayer("accuracy-circle-fill")) {
            map.setPaintProperty("accuracy-circle-fill", "fill-color", color);
          }
          if (map.getLayer("accuracy-circle-stroke")) {
            map.setPaintProperty("accuracy-circle-stroke", "line-color", color);
          }
        }
      } else if (typeof map.addSource === "function") {
        map.addSource("accuracy-circle", {
          type: "geojson",
          data: geojson,
        });
      }

      if (!map.getLayer("accuracy-circle-fill") && typeof map.addLayer === "function") {
        map.addLayer({
          id: "accuracy-circle-fill",
          type: "fill",
          source: "accuracy-circle",
          paint: {
            "fill-color": color,
            "fill-opacity": 0.12,
          },
        });
      }

      if (!map.getLayer("accuracy-circle-stroke") && typeof map.addLayer === "function") {
        map.addLayer({
          id: "accuracy-circle-stroke",
          type: "line",
          source: "accuracy-circle",
          paint: {
            "line-color": color,
            "line-width": 1,
            "line-opacity": 0.25,
          },
        });
      }
    };

    syncAccuracyCircle();
    const loadSubscription = map.on("load", syncAccuracyCircle);
    const styleLoadSubscription = map.on("style.load", syncAccuracyCircle);

    return () => {
      if (typeof loadSubscription.unsubscribe === "function") {
        loadSubscription.unsubscribe();
      } else if (typeof (map as { off?: (event: string, listener: () => void) => void }).off === "function") {
        (map as { off: (event: string, listener: () => void) => void }).off("load", syncAccuracyCircle);
      }
      if (typeof styleLoadSubscription.unsubscribe === "function") {
        styleLoadSubscription.unsubscribe();
      } else if (typeof (map as { off?: (event: string, listener: () => void) => void }).off === "function") {
        (map as { off: (event: string, listener: () => void) => void }).off("style.load", syncAccuracyCircle);
      }
    };
  }, [map, position, isVisible, color]);

  // Final cleanup on unmount
  useEffect(() => {
    return () => {
      if (map) {
        if (map.isStyleLoaded() !== true) return;
        if (map.getLayer("accuracy-circle-fill")) map.removeLayer("accuracy-circle-fill");
        if (map.getLayer("accuracy-circle-stroke")) map.removeLayer("accuracy-circle-stroke");
        if (map.getSource("accuracy-circle")) map.removeSource("accuracy-circle");
      }
    };
  }, [map]);

  return null;
}

export function PreviewPinMarker({
  map,
  coord,
}: {
  map: maplibregl.Map | null;
  coord: { lat: number; lon: number } | null;
}) {
  const markerRef = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    if (!map) return;
    if (!coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lon)) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (markerRef.current) {
      markerRef.current.setLngLat([coord.lon, coord.lat]);
    } else {
      const el = document.createElement("div");
      el.className = "preview-pin-marker";
      el.setAttribute("aria-label", "Selected location");
      el.style.cssText = "pointer-events:none;line-height:0";
      el.innerHTML = `
        <svg width="36" height="48" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.55))">
          <path d="M15 0 C23.284 0 30 6.716 30 15 C30 23.5 15 40 15 40 C15 40 0 23.5 0 15 C0 6.716 6.716 0 15 0 Z" style="fill:#10b981;stroke:white;stroke-width:2"/>
          <circle cx="15" cy="15" r="5" style="fill:white"/>
        </svg>
      `;
      markerRef.current = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([coord.lon, coord.lat])
        .addTo(map);
    }
    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
    };
  }, [map, coord]);
  return null;
}

export function ReplayFocusMarker({
  map,
  position,
  duration = 0,
}: {
  map: maplibregl.Map | null;
  position: { lat: number; lon: number } | null;
  duration?: number;
}) {
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const rafRef = useRef<number | null>(null);
  const addedRef = useRef(false);
  // The marker's currently displayed coordinate, so each new target tweens from where
  // the dot actually is rather than snapping.
  const displayedRef = useRef<{ lat: number; lon: number } | null>(null);

  // Create the marker once per map and reuse it. (A fresh marker on every position
  // change would teleport the dot and defeat the glide.)
  useEffect(() => {
    if (!map) return;
    const el = document.createElement("div");
    el.className = "replay-focus-marker";
    const ring = document.createElement("div");
    ring.className = "replay-focus-ring";
    const dot = document.createElement("div");
    dot.className = "replay-focus-dot";
    el.appendChild(ring);
    el.appendChild(dot);
    markerRef.current = new maplibregl.Marker({ element: el, anchor: "center" });
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      markerRef.current?.remove();
      markerRef.current = null;
      addedRef.current = false;
      displayedRef.current = null;
    };
  }, [map]);

  // Glide toward each new target. Keyed on the primitive lat/lon (not the object) so a
  // re-render with the same pin doesn't restart the tween. duration <= 0 jumps instantly
  // (checkpoints); breadcrumbs interpolate linearly over the beat so the dot slides.
  const lat = position?.lat ?? null;
  const lon = position?.lon ?? null;
  useEffect(() => {
    const marker = markerRef.current;
    if (!map || !marker) return;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (lat === null || lon === null) {
      if (addedRef.current) {
        marker.remove();
        addedRef.current = false;
      }
      displayedRef.current = null;
      return;
    }

    // First reveal (or after being hidden): place and add without a tween.
    if (!addedRef.current || !displayedRef.current || duration <= 0) {
      marker.setLngLat([lon, lat]);
      if (!addedRef.current) {
        marker.addTo(map);
        addedRef.current = true;
      }
      displayedRef.current = { lat, lon };
      return;
    }

    const start = performance.now();
    const { lat: startLat, lon: startLon } = displayedRef.current;
    const dLat = lat - startLat;
    const dLon = lon - startLon;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const curLat = startLat + dLat * t;
      const curLon = startLon + dLon * t;
      marker.setLngLat([curLon, curLat]);
      displayedRef.current = { lat: curLat, lon: curLon };
      rafRef.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    rafRef.current = requestAnimationFrame(step);
  }, [map, lat, lon, duration]);

  return null;
}

const CAPTION_CSS =
  "position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:4px;white-space:nowrap;padding:2px 8px;border-radius:999px;background:var(--bg-card);color:var(--ink-1);font-size:11px;font-weight:600;box-shadow:var(--shadow-card);pointer-events:none;";

export function TravelerLocationMarker({
  map,
  position,
  status,
  rippleCount = 0,
  caption = null,
}: {
  map: maplibregl.Map | null;
  position: { lat: number; lon: number } | null;
  status: TravelerDotStatus;
  /** Each increase plays one ripple; the value present at mount does not. */
  rippleCount?: number;
  caption?: string | null;
}) {
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const hasPosition = position !== null;
  const lat = position?.lat;
  const lon = position?.lon;

  // Create once per map/position-presence; remove only when the position goes
  // away, the map changes, or on unmount. Moves and updates reuse the element.
  useEffect(() => {
    if (!map || !hasPosition) return;
    const el = document.createElement("div");
    el.className = "traveler-location-marker";
    el.dataset.status = "off";
    const ring = document.createElement("div");
    ring.className = "traveler-location-ring";
    const dot = document.createElement("div");
    dot.className = "traveler-location-dot";
    el.appendChild(ring);
    el.appendChild(dot);
    markerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([lon ?? 0, lat ?? 0])
      .addTo(map);
    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
    };
    // lat/lon only seed the first placement; the move effect below follows them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, hasPosition]);

  useEffect(() => {
    if (lat === undefined || lon === undefined) return;
    markerRef.current?.setLngLat([lon, lat]);
  }, [lat, lon, map, hasPosition]);

  useEffect(() => {
    const el = markerRef.current?.getElement();
    if (!el) return;
    el.dataset.status = status;
    let label = el.querySelector<HTMLElement>("[data-traveler-parked-caption]");
    if (!caption) {
      label?.remove();
      return;
    }
    if (!label) {
      label = document.createElement("div");
      label.dataset.travelerParkedCaption = "";
      label.style.cssText = CAPTION_CSS;
      el.appendChild(label);
    }
    label.textContent = caption;
  }, [status, caption, map, hasPosition]);

  const shownRippleRef = useRef(rippleCount);
  useEffect(() => {
    const el = markerRef.current?.getElement();
    if (rippleCount <= shownRippleRef.current) {
      shownRippleRef.current = rippleCount;
      return;
    }
    shownRippleRef.current = rippleCount;
    if (!el) return;
    const ripple = document.createElement("div");
    ripple.className = "traveler-location-ripple";
    const done = () => ripple.remove();
    ripple.addEventListener("animationend", done, { once: true });
    // Fallback for when the animation never runs (calm mode, reduced motion): leave no ring behind.
    window.setTimeout(done, 1800);
    el.insertBefore(ripple, el.querySelector(".traveler-location-dot"));
  }, [rippleCount, map, hasPosition]);

  return null;
}
