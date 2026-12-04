import { describe, expect, it } from "vitest";
import { decideMarkerPublish, jsShouldSend } from "./decisions";

const last = { lat: 47.6, lon: -122.3, sentAt: 1_000_000 };
const moved = { lat: 47.601, lon: -122.3 };

describe("decideMarkerPublish", () => {
  it("sends the first position", () => {
    expect(decideMarkerPublish(null, last, 0)).toEqual({ publish: true, moved: true, elapsedMs: null });
  });

  it("waits 15 s between sends when moved", () => {
    expect(decideMarkerPublish(last, moved, last.sentAt + 14_999).publish).toBe(false);
    expect(decideMarkerPublish(last, moved, last.sentAt + 15_000).publish).toBe(true);
  });

  it("waits 30 s between sends when not moved", () => {
    expect(decideMarkerPublish(last, last, last.sentAt + 29_999).publish).toBe(false);
    expect(decideMarkerPublish(last, last, last.sentAt + 30_000)).toEqual({ publish: true, moved: false, elapsedMs: 30_000 });
  });
});

describe("jsShouldSend", () => {
  it.each([
    [false, false, true],
    [true, false, true],
    [false, true, true],
    [true, true, false],
  ])("adaptive %s, ready %s -> %s", (adaptiveTrackingActive, publishingReady, expected) => {
    expect(jsShouldSend({ adaptiveTrackingActive, publishingReady })).toBe(expected);
  });
});
