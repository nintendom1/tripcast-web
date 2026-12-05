import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getLogs, setEnabled, setPreset } from "../../debug/debugLogger";
import TripMap from "./TripMap";
import { setFixOverlayEnabled } from "../../lib/fixOverlayToggle";
import {
  state,
  geolocationWatchPosition,
  geolocationGetCurrentPosition,
  recordLiveTrailSample,
  nativeLocationMocks,
  mapInstances,
  setupQueries,
  makeJournalEvent,
  mockReplayQueries,
  startReplay,
  render,
  installLocationHooks,
} from "./tripMapTestHarness";

vi.mock("convex/react", async () => (await import("./tripMapTestHarness")).locationConvexReact);
vi.mock("../../providers/BackgroundSaveProvider", () => ({
  useBackgroundSave: () => ({ saves: [], startSave: vi.fn().mockResolvedValue("mock-id"), retrySave: vi.fn(), dismissSave: vi.fn() }),
  BackgroundSaveProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./useTripPath", () => ({
  useTripPath: vi.fn(),
}));
vi.mock("./useLiveTrailPath", () => ({
  useLiveTrailPath: vi.fn(),
}));
vi.mock("./useCloakingZones", () => ({
  useCloakingZones: vi.fn(),
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("../../native/locationWatcher", async () => (await import("./tripMapTestHarness")).locationWatcherModule);
vi.mock("maplibre-gl", async () => (await import("./tripMapTestHarness")).locationMaplibreModule);
vi.mock("./AddCheckpointSheet", async () => (await import("./tripMapTestHarness")).locationCheckpointSheetModule);
vi.mock("./RouteVoteMapOverlay", () => ({ default: () => null }));
vi.mock("./MissionMarkers", () => ({ default: () => null }));
vi.mock("../routevote/RouteVoteButton", async () => (await import("./tripMapTestHarness")).locationRouteVoteButtonModule);
vi.mock("../routevote/RouteVotePanel", async () => (await import("./tripMapTestHarness")).locationRouteVotePanelModule);
vi.mock("../journal/JournalSheet", () => ({ default: () => <div data-testid="journal-sheet" /> }));
vi.mock("../travelfunds/TravelFundsSheet", () => ({ default: () => <div data-testid="funds-sheet" /> }));

installLocationHooks();

describe("TripMap location marker", () => {
  it("turns a breadcrumb into a story during paused replay", async () => {
    setEnabled(true);
    const breadcrumbs = [
      { _id: "bc-1", lat: 47.61, lon: -122.31, sampledAt: 1000 },
      { _id: "bc-2", lat: 47.62, lon: -122.32, sampledAt: 10000 },
    ];
    mockReplayQueries({ breadcrumbs });
    setupQueries({
      journalEvents: [], // No stories, only breadcrumbs
    });

    render(<TripMap token="test-token" role="traveler" />);

    // Start Replay
    const replayHud = await startReplay();
    expect(replayHud).toBeInTheDocument();

    // Pause replay to show Check In button
    const pauseBtn = screen.getByRole("button", { name: /pause replay/i });
    fireEvent.click(pauseBtn);

    // Verify Check In button appears near the breadcrumb
    const checkInBtn = await screen.findByRole("button", { name: "Check In" });
    expect(checkInBtn).toBeInTheDocument();

    // Fine-tune with "Next pin" button
    const nextBtn = screen.getByRole("button", { name: "Next pin" });
    fireEvent.click(nextBtn);

    // Click Check In
    fireEvent.click(checkInBtn);

    // Checkpoint sheet should open (mocked to data-testid="checkpoint-sheet")
    expect(await screen.findByTestId("checkpoint-sheet")).toBeInTheDocument();

    expect(state.lastCheckpointSheetProps.selectedCoordinate).toMatchObject({
      lat: 47.62,
      lon: -122.32,
      source: "replay_breadcrumb",
    });

    expect(state.lastCheckpointSheetProps.prefill).toMatchObject({
      happenedAt: 10000,
    });
  });

  it("hides Check In while replay is playing", async () => {
    setEnabled(true);
    const breadcrumbs = [
      { _id: "bc-1", lat: 47.61, lon: -122.31, sampledAt: 1000 },
      { _id: "bc-2", lat: 47.62, lon: -122.32, sampledAt: 10000 },
    ];
    mockReplayQueries({ breadcrumbs });
    setupQueries({ journalEvents: [] });

    render(<TripMap token="test-token" role="traveler" />);

    await startReplay();

    // Replay starts playing — Check In should NOT be visible.
    expect(screen.queryByRole("button", { name: "Check In" })).toBeNull();
  });

  it("hides Check In for Follower role even when paused on a breadcrumb", async () => {
    setEnabled(true);
    // Two breadcrumbs so canReplayTrip (pins.length > 1) lets the HUD activate.
    const breadcrumbs = [
      { _id: "bc-1", lat: 47.61, lon: -122.31, sampledAt: 1000 },
      { _id: "bc-2", lat: 47.62, lon: -122.32, sampledAt: 10000 },
    ];
    mockReplayQueries({ breadcrumbs });
    setupQueries({
      journalEvents: [],
      latestLiveTrailSample: breadcrumbs.at(-1),
      allowFollowersTripPath: true,
    });

    render(<TripMap token="test-token" role="follower" />);

    await startReplay();
    const pauseBtn = screen.getByRole("button", { name: /pause replay/i });
    fireEvent.click(pauseBtn);

    // Follower is paused on a breadcrumb — the role gate must still hide Check In.
    expect(screen.queryByRole("button", { name: "Check In" })).toBeNull();
  });

  it("hides Check In when paused on a story (checkpoint) pin", async () => {
    setEnabled(true);
    // Two story pins so canReplayTrip (pins.length > 1) lets the Replay HUD open;
    // the playhead starts on a checkpoint, which is exactly what we want to assert against.
    const storyEvents = [
      makeJournalEvent({ _id: "story-1", occurredAt: 1000, lat: 47.61, lon: -122.31, title: "Pike Place" }),
      makeJournalEvent({ _id: "story-2", occurredAt: 2000, lat: 47.62, lon: -122.32, title: "Pioneer Square" }),
    ];
    setupQueries({ journalEvents: storyEvents });
    mockReplayQueries({ stories: storyEvents });

    render(<TripMap token="test-token" role="traveler" />);

    await startReplay();
    const pauseBtn = screen.getByRole("button", { name: /pause replay/i });
    fireEvent.click(pauseBtn);

    // The only pin in the replay is a story (checkpoint kind) — no Check In should appear.
    expect(screen.queryByRole("button", { name: "Check In" })).toBeNull();
  });
});

describe("TripMap fix overlay debug densifier", () => {
  // The densifier is a 4s getCurrentPosition poll that runs only while the GPS Fix
  // Overlay debug toggle is on. It feeds the real sampler a dense stream so the
  // overlay finally shows the close-spaced fixes the native 50m distanceFilter would
  // otherwise eat — rejected (red) while stationary, emitted (green) on movement.
  afterEach(() => {
    // Reset module-level cached flag so it can't leak into other suites.
    setFixOverlayEnabled(false);
  });

  function overlayFeatureOutcomes(): string[] {
    const map = mapInstances.at(-1);
    const calls = (map?.addSource as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c: unknown[]) => c[0] === "live-trail-fix-overlay",
    );
    const last = calls.at(-1);
    const data = last?.[1] as { data?: { features?: Array<{ properties?: { outcome?: string } }> } } | undefined;
    return (data?.data?.features ?? []).map((f) => f.properties?.outcome ?? "");
  }

  it("polls getCurrentPosition on a 4s cadence only while the overlay is enabled", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setFixOverlayEnabled(true);
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    geolocationGetCurrentPosition.mockImplementation((onSuccess: (p: unknown) => void) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
    });
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    // Sharing emits via the watch, not getCurrentPosition — the poll starts at 0.
    const before = geolocationGetCurrentPosition.mock.calls.length;
    act(() => { vi.advanceTimersByTime(4000); });
    expect(geolocationGetCurrentPosition.mock.calls.length).toBe(before + 1);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(geolocationGetCurrentPosition.mock.calls.length).toBe(before + 2);

    vi.useRealTimers();
  });

  it("never polls getCurrentPosition while the overlay is off", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setFixOverlayEnabled(false);
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    // Baseline ignores the one-shot launch fix; the densifier must add nothing.
    const before = geolocationGetCurrentPosition.mock.calls.length;
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(geolocationGetCurrentPosition.mock.calls.length).toBe(before);

    vi.useRealTimers();
  });

  it("rejects stationary polled fixes (red dots) and emits after moving >50m (green dot)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    setFixOverlayEnabled(true);
    geolocationWatchPosition.mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
      return 42;
    });
    // Stationary: every poll returns the same coordinates as the opening breadcrumb.
    geolocationGetCurrentPosition.mockImplementation((onSuccess: (p: unknown) => void) => {
      onSuccess({ coords: { latitude: 47.62, longitude: -122.34, accuracy: 9 } });
    });
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });

    render(<TripMap token="test-token" role="traveler" />);
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));

    // Opening force-emit on share: one recorded breadcrumb (green).
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(1);

    // Three stationary polls within the 120s heartbeat: all rejected, no new emits.
    act(() => { vi.advanceTimersByTime(4000); });
    act(() => { vi.advanceTimersByTime(4000); });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(1);
    // The overlay buffer holds the rejected (red) fixes the user was missing.
    expect(overlayFeatureOutcomes()).toContain("rejected");

    // Move >50m (0.001 deg lat ≈ 111m): the next poll emits (green).
    geolocationGetCurrentPosition.mockImplementation((onSuccess: (p: unknown) => void) => {
      onSuccess({ coords: { latitude: 47.621, longitude: -122.34, accuracy: 9 } });
    });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(2);
    expect(overlayFeatureOutcomes()).toContain("emitted");

    vi.useRealTimers();
  });
});

describe("TripMap developer GPS kill", () => {
  it("stops native tracking, preserves samples, and exposes manual recovery", async () => {
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    setEnabled(true);
    setPreset("gps-trace");
    nativeLocationMocks.isNativeLocationAvailable.mockReturnValue(true);
    nativeLocationMocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    setupQueries({
      liveTrailStatus: { enabled: true, visibleToFollowers: false },
    });
    const onEnableGps = vi.fn();

    render(
      <TripMap
        token="test-token"
        role="traveler"
        gpsSuppressedUntil={Date.now() + 30_000}
        onEnableGps={onEnableGps}
      />,
    );

    await waitFor(() => {
      expect(nativeLocationMocks.stopNativeLocationTracking).toHaveBeenCalledWith({
        pendingSamples: "preserve",
      });
    });
    expect(nativeLocationMocks.startNativeLocationWatch).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/GPS disabled for/i);
    expect(getLogs().some((entry) =>
      entry.action === "gps:developer-kill:teardown-acknowledged"
    )).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: /enable gps/i }));
    expect(onEnableGps).toHaveBeenCalledTimes(1);
  });
});
