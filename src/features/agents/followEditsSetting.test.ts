import { beforeEach, describe, expect, it } from "vitest";

import {
  getFollowEdits,
  getFollowOverStory,
  getSwitchTrips,
  setFollowEdits,
  setFollowOverStory,
  setSwitchTrips,
} from "./followEditsSetting";

beforeEach(() => localStorage.clear());

describe("Follow AI Edits settings", () => {
  it("are all off by default", () => {
    expect([getFollowEdits(), getSwitchTrips(), getFollowOverStory()]).toEqual([false, false, false]);
  });

  it("keep Allow AI navigation while viewing a story in its own key, in effect only while Follow AI Edits is on", () => {
    setFollowOverStory(true);
    expect(localStorage.getItem("tripcast.agent.followOverStory")).toBe("true");
    expect(getFollowOverStory()).toBe(false);
    setFollowEdits(true);
    expect(getFollowOverStory()).toBe(true);
    expect(getSwitchTrips()).toBe(false);
    setFollowEdits(false);
    expect(getFollowOverStory()).toBe(false);
    setFollowEdits(true);
    expect(getFollowOverStory()).toBe(true);
    setFollowOverStory(false);
    expect(getFollowOverStory()).toBe(false);
    setSwitchTrips(true);
    expect(getFollowOverStory()).toBe(false);
  });
});
