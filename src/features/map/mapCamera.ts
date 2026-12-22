import type maplibregl from "maplibre-gl";
import type { FocusGeometry } from "./focusCoordinate";

export const SEATTLE_CENTER: [number, number] = [-122.3321, 47.6062];

export type FocusEntry = {
  coord: { lat: number; lon: number };
  trigger: string;
  sheetSelector: string | null;
  minZoom?: number;
  geometry: FocusGeometry;
};

export type ActiveFocus =
  | {
      kind: "center";
      coord: { lat: number; lon: number };
      trigger: string;
      sheetSelector: string | null;
      minZoom?: number;
      duration?: number;
    }
  | {
      kind: "fit";
      bounds: [[number, number], [number, number]];
      trigger: string;
      sheetSelector: string | null;
      maxZoom?: number;
      duration?: number;
    };

/** How long after a focus the user's first pan counts as "teach me the spot". */
export const FOCUS_TEACH_WINDOW_MS = 8_000;
/** In calibration mode, ignore teach drags smaller than this (mouse jitter). */
export const FOCUS_ADJUST_MIN_PX = 20;
/** Sheet height change (px) below which a resize does not trigger a recenter. */
export const SHEET_RESIZE_THRESHOLD_PX = 8;
/** A sheet shorter than this is closing/animating out — never recenter for it. */
export const SHEET_MIN_OPEN_PX = 120;
/** Debounce window collapsing animate-in resize frames into one recenter. */
export const SHEET_RESIZE_DEBOUNCE_MS = 120;
/** Photo Roulette targets the center of the map area visible between HUD and sheet. */
export const PHOTO_ROULETTE_ANCHOR = { x: 0.5, y: 0.5 } as const;

export function isFiniteLngLatBounds(
  bounds: [[number, number], [number, number]],
) {
  return bounds.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat));
}

export function roundedCoordinate(value: number) {
  return Number(value.toFixed(4));
}

export function setMapInteractionsEnabled(map: maplibregl.Map, enabled: boolean) {
  const handlers = [
    map.dragPan,
    map.scrollZoom,
    map.boxZoom,
    map.dragRotate,
    map.keyboard,
    map.doubleClickZoom,
    map.touchZoomRotate,
  ];
  for (const handler of handlers) {
    if (enabled) {
      handler.enable();
    } else {
      handler.disable();
    }
  }
}
