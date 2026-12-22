import type { JournalEvent } from "../../convex/tripcastApi";

export type CoordinatePickMode = {
  label: string;
  callback: (coord: { lat: number; lon: number }) => void;
  /** Sheet selector that owns the originating form, used to re-center the
   * map above it after confirm so the picked point isn't hidden by the sheet. */
  sheetSelector: string | null;
  /** Existing coordinate the form holds (e.g. when editing an existing pin via
   * "Change"). The picker eases the map to this point on entry so the user
   * starts looking at the original location instead of wherever they were panning. */
  initialCoord?: { lat: number; lon: number } | null;
};

export type CoordinatePickOptions = {
  initialCoord?: { lat: number; lon: number } | null;
};

export type CoordinatePickRequest = (
  callback: (coord: { lat: number; lon: number }) => void,
  options?: CoordinatePickOptions,
) => void;

export type RouteVoteCoordinatePickRequest = (
  optionIndex: number,
  callback: (coord: { lat: number; lon: number }) => void,
  options?: CoordinatePickOptions,
) => void;

export type DebugOpenSource = {
  source: string;
  sourceLabel: string;
};

export const UNKNOWN_DEBUG_SOURCE: DebugOpenSource = {
  source: "unknown",
  sourceLabel: "Unknown",
};

// Names which watcher (if any) currently owns GPS. `live-pill` is the only
// background-allowed reason. `map-foreground` is the foreground browser
// fallback that must be torn down on visibilitychange→hidden.
export type GpsOwner =
  | { kind: "native"; reason: "live-pill"; startedAt: number }
  | { kind: "browser"; reason: "map-foreground"; startedAt: number }
  | null;
export type SelectedStoryDetail = {
  eventId: string;
  checkpointId?: string;
  fallbackEvent: JournalEvent;
};

export type StoryNavigationDirection = "previous" | "next";
