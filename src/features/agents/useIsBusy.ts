// Whether the Traveler is busy, so that Follow AI Edits must not open anything. The app and the map each report the
// state they own with `useIsBusy`; dialogs and menus owned by other components are found on the page.
import { useLayoutEffect } from "react";

import { isTripsPaneOpen } from "../trips/paneExclusion";

export type BusyCondition =
  | "dockPane"
  | "travelerState"
  | "storyDetail"
  | "checkIn" // also the Story form
  | "quickMenu"
  | "coordinatePick"
  | "mapDialog"
  | "placement"
  | "replay"
  | "options"
  | "endTrip"
  | "credits"
  | "introReplay"
  | "otherScreen"
  | "signIn";

export type BusyConditions = Partial<Record<BusyCondition, boolean>>;

// The sheets Follow AI Edits opens itself.
const FOLLOWED_SHEETS = '[data-role="missions-sheet"], [data-role="story-detail"]';

const strict = new Set<symbol>();
const followable = new Set<symbol>();
// True from the moment Follow AI Edits opens an item until the Traveler touches the screen or a key.
let followOwned = false;

export function setFollowOwned(owned: boolean): void {
  followOwned = owned;
}

export function isBusy(): boolean {
  if (strict.size > 0 || isTripsPaneOpen()) return true;
  if (!followOwned && followable.size > 0) return true;
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')).some(
    (dialog) => !(followOwned && dialog.matches(FOLLOWED_SHEETS)),
  );
}

function useReport(reports: Set<symbol>, busy: boolean) {
  useLayoutEffect(() => {
    if (!busy) return;
    const key = Symbol();
    reports.add(key);
    return () => {
      reports.delete(key);
    };
  }, [reports, busy]);
}

/**
 * Reports this component's busy conditions while it is mounted and returns `isBusy`. `ownItem` is for what Follow AI
 * Edits can open itself: it counts only once the item is the Traveler's.
 */
export function useIsBusy(conditions: BusyConditions, ownItem: BusyConditions = {}): () => boolean {
  useReport(strict, Object.values(conditions).some(Boolean));
  useReport(followable, Object.values(ownItem).some(Boolean));
  return isBusy;
}
