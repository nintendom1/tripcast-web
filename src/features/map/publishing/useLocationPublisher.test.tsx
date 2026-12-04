import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixFromBrowserPosition, fixFromNative, type PublishingTags } from "./fix";
import { useLocationPublisher } from "./useLocationPublisher";

const mocks = vi.hoisted(() => ({
  marker: vi.fn(),
  trail: vi.fn(),
  tags: null as { tripId: string; publishingEpoch: number } | null,
  listeners: new Set<() => void>(),
  adaptiveActive: false,
  publishingReady: false,
}));

vi.mock("convex/react", () => ({
  useMutation: (ref: unknown) => (ref === "marker" ? mocks.marker : mocks.trail),
}));
vi.mock("../../../convex/tripcastApi", () => ({
  tripcastApi: {
    travelerLocations: { updateTravelerLocation: "marker" },
    liveTrail: { travelerRecordLiveTrailSample: "trail" },
  },
}));
vi.mock("../../../debug/useDebugLogger", () => {
  const log = { logGps: vi.fn(), error: vi.fn() };
  return { useDebugLogger: () => log };
});
vi.mock("../../../native/locationWatcher", () => ({ isAdaptiveNativeTrackingActive: () => mocks.adaptiveActive }));
vi.mock("../../../native/nativePublishingSignal", () => ({
  getNativePublishingTags: () => mocks.tags,
  isNativePublishingReady: () => mocks.publishingReady,
  subscribeNativePublishingTags: (listener: () => void) => {
    mocks.listeners.add(listener);
    return () => mocks.listeners.delete(listener);
  },
}));

const NOW = Date.parse("2026-01-01T12:00:00Z");
const AUTUMN = { tripId: "trip-autumn", publishingEpoch: 3 };
const SUMMER = { tripId: "trip-summer", publishingEpoch: 4 };

function position(timestamp: number): GeolocationPosition {
  return { timestamp, coords: { latitude: 47.6, longitude: -122.3, accuracy: 5, speed: null } } as GeolocationPosition;
}

function setTags(tags: PublishingTags) {
  mocks.tags = tags;
  act(() => mocks.listeners.forEach((listener) => listener()));
}

function sentIds(mutation: typeof mocks.marker): string[] {
  return mutation.mock.calls.map(([args]) => args.clientSampleId);
}

function renderPublisher(isHeld = () => false) {
  const refs = {
    isLocationSharingRef: { current: true },
    liveTrailEnabledRef: { current: true },
    liveTrailCanRecordRef: { current: true },
    isAppActiveRef: { current: true },
  };
  const hook = renderHook(() =>
    useLocationPublisher({
      token: "token",
      role: "traveler",
      trailStatus: undefined,
      liveTrailEnabled: true,
      latestSample: undefined,
      isHeld,
      isInsideCloakingZone: () => false,
      insideCloakingZoneRef: { current: false },
      ...refs,
    }),
  );
  return { ...hook, refs };
}

describe("useLocationPublisher", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.tags = AUTUMN;
    mocks.adaptiveActive = false;
    mocks.publishingReady = false;
    mocks.marker.mockReset().mockResolvedValue(null);
    mocks.trail.mockReset().mockResolvedValue(null);
  });
  afterEach(() => {
    mocks.listeners.clear();
    vi.useRealTimers();
  });

  it("stamps a trail sample with a browser fix's capture time (T - 20 s)", () => {
    const { result } = renderPublisher();
    act(() => result.current.handleFix(fixFromBrowserPosition(position(NOW - 20_000), "browser-watch", AUTUMN)));
    expect(mocks.trail).toHaveBeenCalledExactlyOnceWith(
      { token: "token", lat: 47.6, lon: -122.3, accuracy: 5, sampledAt: NOW - 20_000, ...AUTUMN, clientSampleId: expect.any(String) },
    );
    expect(mocks.marker).toHaveBeenCalledExactlyOnceWith(
      { token: "token", lat: 47.6, lon: -122.3, accuracy: 5, ...AUTUMN, clientSampleId: expect.any(String) },
    );
  });

  it("never sends a sample time later than the device clock", () => {
    const { result } = renderPublisher();
    act(() => result.current.handleFix(fixFromNative({ lat: 47.6, lon: -122.3, at: NOW + 60_000 }, AUTUMN)));
    expect(mocks.trail).toHaveBeenCalledWith(expect.objectContaining({ sampledAt: NOW }));
  });

  it.each(["start", "resume"] as const)("%s keeps a 5 minute old position's capture time", (method) => {
    const { result } = renderPublisher();
    const fix = fixFromBrowserPosition(position(NOW - 300_000), "browser-watch", AUTUMN);
    act(() => result.current[method](fix));
    expect(mocks.trail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sampledAt: NOW - 300_000 }));
  });

  it("drops a remembered position captured under another epoch", () => {
    const { result, refs } = renderPublisher();
    const fix = fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN);
    setTags(SUMMER);
    expect(refs.isLocationSharingRef.current).toBe(false);
    act(() => {
      result.current.start(fix);
      result.current.resume(fix);
      result.current.stop(fix);
    });
    expect(mocks.marker).not.toHaveBeenCalled();
    expect(mocks.trail).not.toHaveBeenCalled();
  });

  it("records the closing breadcrumb at the shown position's capture time", () => {
    const { result } = renderPublisher();
    act(() => result.current.stop(fixFromBrowserPosition(position(NOW - 60_000), "browser-watch", AUTUMN)));
    expect(mocks.trail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sampledAt: NOW - 60_000 }));
    expect(mocks.marker).not.toHaveBeenCalled();
  });

  it("sends nothing while ready Adaptive native tracking publishes", () => {
    mocks.adaptiveActive = true;
    mocks.publishingReady = true;
    const { result } = renderPublisher();
    const fix = fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN);
    act(() => {
      result.current.handleFix(fix);
      result.current.stop(fix);
    });
    expect(mocks.marker).not.toHaveBeenCalled();
    expect(mocks.trail).not.toHaveBeenCalled();
  });

  it("sends a handled fix under the tags stored on it", () => {
    const { result } = renderPublisher();
    const fix = fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN);
    mocks.tags = SUMMER;
    act(() => result.current.handleFix(fix));
    expect(mocks.marker).toHaveBeenCalledWith(expect.objectContaining(AUTUMN));
    expect(mocks.trail).toHaveBeenCalledWith(expect.objectContaining(AUTUMN));
  });

  it("gives every emitted marker update and trail sample its own id", () => {
    const { result } = renderPublisher();
    const fix = fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN);
    // The same remembered position sent twice is two samples: a reused id would never refresh the marker.
    act(() => result.current.start(fix));
    vi.advanceTimersByTime(60_000);
    act(() => result.current.resume(fix));
    const ids = [...sentIds(mocks.marker), ...sentIds(mocks.trail)];
    expect(ids).toHaveLength(4);
    for (const id of ids) expect(id).toEqual(expect.stringMatching(/.+/));
    expect(new Set(ids).size).toBe(4);
  });

  it("still makes distinct ids without crypto.randomUUID", () => {
    vi.stubGlobal("crypto", {});
    const { result } = renderPublisher();
    act(() => result.current.handleFix(fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN)));
    vi.unstubAllGlobals();
    const [marker, trail] = [sentIds(mocks.marker)[0], sentIds(mocks.trail)[0]];
    expect(marker).toEqual(expect.stringMatching(/.+/));
    expect(trail).not.toBe(marker);
  });

  // The publisher has no retry or queue of its own. One added here must keep the failed send's id.
  it("never re-sends a failed send under another id", async () => {
    mocks.marker.mockRejectedValue(new Error("offline"));
    mocks.trail.mockRejectedValue(new Error("offline"));
    const { result } = renderPublisher();
    await act(async () => {
      result.current.handleFix(fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(new Set(sentIds(mocks.marker)).size).toBe(1);
    expect(new Set(sentIds(mocks.trail)).size).toBe(1);
  });

  it("makes no id for a held or throttled fix", () => {
    const randomUUID = vi.spyOn(crypto, "randomUUID");
    let held = true;
    const { result } = renderPublisher(() => held);
    const fix = fixFromBrowserPosition(position(NOW), "browser-watch", AUTUMN);
    act(() => result.current.handleFix(fix));
    expect(randomUUID).not.toHaveBeenCalled();
    held = false;
    act(() => result.current.handleFix(fix));
    expect(randomUUID).toHaveBeenCalledTimes(2);
    // Marker throttled and trail sample rejected by the sampler.
    act(() => result.current.handleFix(fix));
    expect(randomUUID).toHaveBeenCalledTimes(2);
    randomUUID.mockRestore();
  });
});
