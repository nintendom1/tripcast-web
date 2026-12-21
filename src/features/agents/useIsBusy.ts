// Whether the Traveler is busy, so that Follow AI Edits must not open anything. The app and the map each report the
// state they own with `useIsBusy`; dialogs and menus owned by other components are found on the page.
import { useLayoutEffect } from "react";

import { isTripsPaneOpen } from "../trips/paneExclusion";

export type BusyCondition =
  | "dockPane"
  | "travelerState"
  | "storyDetail" // a read-only Story: see `ignoreStory`
  | "storyEditing" // the Story's editor: never replaced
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
const STORY_SHEET = '[data-role="story-detail"]';
const FOLLOWED_SHEETS = `[data-role="missions-sheet"], ${STORY_SHEET}`;

const strict = new Set<symbol>();
const followable = new Set<symbol>();
// A Story open for reading. Like `followable`, but a followed write may be allowed to replace it.
const reading = new Set<symbol>();
// True from the moment Follow AI Edits opens an item until the Traveler touches the screen or a key.
let followOwned = false;

export function setFollowOwned(owned: boolean): void {
  followOwned = owned;
}

/**
 * `ignoreStory`: a followed write that may replace a Story being read (navigation, or the "Allow AI navigation while
 * viewing a story" setting). It ignores only the read-only Story and its sheet; a Story's editor reports `storyEditing`
 * and every form, dialog, menu, pane and Replay still counts.
 */
export function isBusy({ ignoreStory = false }: { ignoreStory?: boolean } = {}): boolean {
  if (strict.size > 0 || isTripsPaneOpen()) return true;
  if (!followOwned && followable.size > 0) return true;
  if (!followOwned && !ignoreStory && reading.size > 0) return true;
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')).some(
    (dialog) =>
      !(followOwned && dialog.matches(FOLLOWED_SHEETS)) && !(ignoreStory && dialog.matches(STORY_SHEET)),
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
 * Edits can open itself: it counts only once the item is the Traveler's. Its `storyDetail` is reported apart, so that
 * `isBusy({ ignoreStory: true })` can skip it.
 */
export function useIsBusy(conditions: BusyConditions, ownItem: BusyConditions = {}): typeof isBusy {
  const { storyDetail = false, ...rest } = ownItem;
  useReport(strict, Object.values(conditions).some(Boolean));
  useReport(followable, Object.values(rest).some(Boolean));
  useReport(reading, storyDetail);
  return isBusy;
}
