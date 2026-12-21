import { useSyncExternalStore } from "react";

// Follow AI Edits, saved on this device. Also switch trips and Allow AI navigation while viewing a story keep their
// value while Follow AI Edits is off but have no effect then.
const FOLLOW_KEY = "tripcast.agent.followEdits";
const SWITCH_KEY = "tripcast.agent.switchTrips";
const OVER_STORY_KEY = "tripcast.agent.followOverStory";

const listeners = new Set<() => void>();

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function write(key: string, enabled: boolean): void {
  try {
    localStorage.setItem(key, enabled ? "true" : "false");
  } catch {
    // Storage blocked: the setting stays off.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getFollowEdits = () => read(FOLLOW_KEY);
export const setFollowEdits = (enabled: boolean) => write(FOLLOW_KEY, enabled);
/** True only while Follow AI Edits is on too. */
export const getSwitchTrips = () => read(FOLLOW_KEY) && read(SWITCH_KEY);
export const setSwitchTrips = (enabled: boolean) => write(SWITCH_KEY, enabled);

/** True only while Follow AI Edits is on too: a followed write may replace a Story the Traveler is reading. */
export const getFollowOverStory = () => read(FOLLOW_KEY) && read(OVER_STORY_KEY);
export const setFollowOverStory = (enabled: boolean) => write(OVER_STORY_KEY, enabled);

export const useFollowEdits = () => useSyncExternalStore(subscribe, getFollowEdits, getFollowEdits);
export const useSwitchTrips = () => useSyncExternalStore(subscribe, getSwitchTrips, getSwitchTrips);
export const useFollowOverStory = () => useSyncExternalStore(subscribe, getFollowOverStory, getFollowOverStory);
