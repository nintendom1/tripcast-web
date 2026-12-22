// What Replay does over time: beats, buffering, pausing, closing, and where a session may start. Beats run on fake
// timers one at a time, so a test always knows which pin the playhead stands on. Every coordinate is synthetic.

import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { tripcastApi } from "../../convex/tripcastApi";
import { getLogs, setEnabled } from "../../debug/debugLogger";
import TripMap from "./TripMap";
import { useTripPath } from "./useTripPath";
import { getLiveTrailCache } from "./liveTrailCache";
import {
  convexQuery,
  installLocationHooks,
  locationConvexReact,
  makeJournalEvent,
  mapEaseTo,
  mapFitBounds,
  mockReplayQueries,
  render,
  setupQueries,
} from "./tripMapTestHarness";

const music = vi.hoisted(() => ({ sfx: vi.fn(), setOverride: vi.fn(), setSuppressed: vi.fn(), setScenario: vi.fn() }));

vi.mock("convex/react", async () => (await import("./tripMapTestHarness")).locationConvexReact);
// One stable object, as the real provider hands out.
vi.mock("../../providers/MusicProvider", () => ({ useMusicSafe: () => music }));
vi.mock("../../providers/BackgroundSaveProvider", () => ({
  useBackgroundSave: () => ({ saves: [], startSave: vi.fn(), retrySave: vi.fn(), dismissSave: vi.fn() }),
  BackgroundSaveProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./useTripPath", () => ({ useTripPath: vi.fn() }));
vi.mock("./useLiveTrailPath", () => ({ useLiveTrailPath: vi.fn() }));
vi.mock("./useCloakingZones", () => ({ useCloakingZones: vi.fn() }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("../../native/locationWatcher", async () => (await import("./tripMapTestHarness")).locationWatcherModule);
vi.mock("maplibre-gl", async () => (await import("./tripMapTestHarness")).locationMaplibreModule);
vi.mock("./AddCheckpointSheet", async () => (await import("./tripMapTestHarness")).locationCheckpointSheetModule);
vi.mock("./RouteVoteMapOverlay", () => ({ default: () => null }));
vi.mock("./MissionMarkers", () => ({ default: () => null }));
vi.mock("../routevote/RouteVotePanel", async () => (await import("./tripMapTestHarness")).locationRouteVotePanelModule);
vi.mock("../journal/JournalSheet", () => ({ default: () => <div data-testid="journal-sheet" /> }));
vi.mock("../travelfunds/TravelFundsSheet", () => ({ default: () => <div data-testid="funds-sheet" /> }));

installLocationHooks();

const TOKEN = "test-token";
// Like the real client, one stable instance across renders: a new one would restart the finale's start effect.
const convexClient = { query: convexQuery };
const CUTOFF = Date.UTC(2026, 5, 2, 12, 0);
const BEAT_MS = 200;

/** Breadcrumbs 10 s apart from the cutoff on; number `i` sits at longitude `-i`. */
const crumbs = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ _id: `crumb-${i}`, lat: 10, lon: -i, sampledAt: CUTOFF + i * 10_000 }));

beforeAll(async () => {
  // Loaded up front, so opening one of these lazy sheets needs no waiting on the clock.
  await Promise.all([
    import("./ReplayStartSheet"),
    import("./ReplaySettingsSheet"),
    import("./ReplaySpeedSheet"),
    import("./ReplayDateRangeSheet"),
  ]);
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  setEnabled(true);
  locationConvexReact.useConvex.mockReturnValue(convexClient);
});

/** Lets promise chains (pages, lazy sheets) settle without moving the fake clock. */
async function settle() {
  for (let i = 0; i < 5; i += 1) await act(() => new Promise<void>((resolve) => { setImmediate(resolve); }));
}

async function tick(ms: number) {
  act(() => { vi.advanceTimersByTime(ms); });
  await settle();
}

async function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
}

async function startFromBeginning() {
  await settle();
  await click("Replay");
  await click(/Start from beginning/);
  expect(screen.getByRole("group", { name: "Trip Replay" })).toBeInTheDocument();
}

/** Numbers of the breadcrumbs the Replay camera moved to, in order. */
const visited = () => mapEaseTo.mock.calls.map(([options]) => Math.abs((options as { center: number[] }).center[0]));
const isPlaying = () => screen.queryByRole("button", { name: "Pause replay" }) !== null;
const trail = () => vi.mocked(useTripPath).mock.calls.at(-1)![6];
const logged = (action: string) => getLogs().filter((entry) => entry.action === action);
const pageRequests = () =>
  convexQuery.mock.calls
    .filter(([query]) => query === tripcastApi.liveTrail.listReplayLiveTrailSamples)
    .map(([, args]) => args as { startAt?: number; endAt?: number; paginationOpts: { cursor: string | null } });

const cutoffPreferences = (cutoffAt?: number) => ({
  travelerPreferences: {
    travelerTimeZone: "UTC",
    ...(cutoffAt === undefined ? {} : { followerContentCutoffEnabled: true, followerContentCutoffAt: cutoffAt }),
  },
});

/** Holds back every breadcrumb page after the first until `release`. */
function holdLaterPages() {
  const answer = convexQuery.getMockImplementation()!;
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => { open = resolve; });
  convexQuery.mockImplementation(async (query: unknown, args: { paginationOpts?: { cursor?: string | null } }) => {
    if (query === tripcastApi.liveTrail.listReplayLiveTrailSamples && args.paginationOpts?.cursor) await gate;
    return answer(query, args);
  });
  return async () => {
    open();
    await settle();
  };
}

describe("TripMap Replay playback", () => {
  it("pauses to buffer at the last loaded pin and plays on when the next page arrives", async () => {
    mockReplayQueries({ breadcrumbs: crumbs(70), breadcrumbPageSize: 51 });
    const release = holdLaterPages();
    render(<TripMap token={TOKEN} role="traveler" />);
    await startFromBeginning();

    for (let beat = 0; beat < 50; beat += 1) await tick(BEAT_MS);
    expect(visited().at(-1)).toBe(50);
    expect(screen.getByText("Buffering replay…")).toBeInTheDocument();
    expect(isPlaying()).toBe(false);
    expect(logged("replay:buffer:start").map((entry) => entry.details)).toEqual([
      expect.objectContaining({ reason: "loaded-edge", playhead: 50, pins: 51 }),
    ]);
    // The page was asked for once, before the playhead reached the edge, and not again while it loads.
    expect(pageRequests().map((args) => args.paginationOpts.cursor)).toEqual([null, "51"]);
    await tick(5_000);
    expect(visited().at(-1)).toBe(50);

    await release();
    expect(isPlaying()).toBe(true);
    expect(screen.queryByText("Buffering replay…")).not.toBeInTheDocument();
    expect(logged("replay:buffer:end")).toHaveLength(1);
    await tick(BEAT_MS);
    expect(visited().slice(-2)).toEqual([50, 51]);
    expect(pageRequests()).toHaveLength(2);
  });

  it("fits the whole route at the end, waits five seconds and starts over", async () => {
    mockReplayQueries({ breadcrumbs: crumbs(4) });
    render(<TripMap token={TOKEN} role="traveler" />);
    await startFromBeginning();
    mapFitBounds.mockClear();

    for (let beat = 0; beat < 4; beat += 1) await tick(BEAT_MS);
    expect(visited()).toEqual([0, 1, 2, 3]);
    expect(mapFitBounds).toHaveBeenCalledTimes(1);
    const [bounds, options] = mapFitBounds.mock.calls[0];
    expect(bounds).toEqual([[-3, 10], [-0, 10]]);
    expect(options).toMatchObject({ maxZoom: 14, padding: expect.objectContaining({ bottom: expect.any(Number) }) });

    await tick(4_900);
    expect(visited()).toHaveLength(4);
    await tick(100);
    expect(visited()).toEqual([0, 1, 2, 3, 0]);
  });

  it("plays the finale at half speed and leaves the chosen speed alone", async () => {
    mockReplayQueries({ breadcrumbs: crumbs(5) });
    const { rerender } = render(<TripMap token={TOKEN} role="traveler" finaleReplayActive />);
    await settle();
    expect(visited()).toEqual([0]);
    expect(mapEaseTo.mock.calls[0]![0]).toEqual(expect.objectContaining({ duration: 2 * BEAT_MS }));
    await tick(2 * BEAT_MS - 1);
    expect(visited()).toEqual([0]);
    await tick(1);
    expect(visited()).toEqual([0, 1]);

    rerender(<TripMap token={TOKEN} role="traveler" finaleReplayActive={false} />);
    await settle();
    mapEaseTo.mockClear();
    await startFromBeginning();
    expect(screen.getByRole("button", { name: "Open replay settings" })).toHaveTextContent("1x");
    expect(mapEaseTo.mock.calls[0]![0]).toEqual(expect.objectContaining({ duration: BEAT_MS }));
    await tick(BEAT_MS);
    expect(visited()).toEqual([0, 1]);
  });

  it("closes with one close sound when a sheet opens", async () => {
    mockReplayQueries({ breadcrumbs: crumbs(5) });
    render(<TripMap token={TOKEN} role="traveler" />);
    await startFromBeginning();
    music.sfx.mockClear();

    await click(/^Journal/);

    expect(screen.getByTestId("journal-sheet")).toBeInTheDocument();
    expect(logged("replay:close").map((entry) => entry.details)).toEqual([expect.objectContaining({ reason: "ui-opened" })]);
    expect(music.sfx.mock.calls.filter(([sound]) => sound === "close")).toHaveLength(1);
    const moves = visited().length;
    await tick(5_000);
    expect(visited()).toHaveLength(moves);
    expect(music.sfx.mock.calls.filter(([sound]) => sound === "close")).toHaveLength(1);
  });

  it("pauses under a control sheet and plays on when it closes, unless it was paused before", async () => {
    mockReplayQueries({ breadcrumbs: crumbs(9) });
    render(<TripMap token={TOKEN} role="traveler" />);
    await startFromBeginning();
    await tick(BEAT_MS);
    expect(visited()).toEqual([0, 1]);

    await click("Change replay date range");
    expect(isPlaying()).toBe(false);
    await tick(5_000);
    expect(visited()).toEqual([0, 1]);
    await click("Cancel");
    expect(isPlaying()).toBe(true);
    await tick(BEAT_MS);
    expect(visited()).toEqual([0, 1, 2]);

    await click("Pause replay");
    await click("Change replay date range");
    await click("Cancel");
    expect(isPlaying()).toBe(false);
    await tick(5_000);
    expect(visited()).toEqual([0, 1, 2]);
  });
});

describe("TripMap Replay and the Follower cutoff", () => {
  it("empties the session and pauses when the cutoff changes during Replay", async () => {
    setupQueries(cutoffPreferences(CUTOFF));
    mockReplayQueries({ breadcrumbs: crumbs(70), breadcrumbPageSize: 51 });
    const release = holdLaterPages();
    const { rerender } = render(<TripMap token={TOKEN} role="traveler" />);
    await startFromBeginning();
    expect(trail()).toHaveLength(51);
    const replaceReplay = vi.spyOn(getLiveTrailCache(TOKEN, "traveler"), "replaceReplay");

    setupQueries(cutoffPreferences(CUTOFF + 300_000));
    rerender(<TripMap token={TOKEN} role="traveler" />);
    await settle();
    expect(trail()).toEqual([]);
    expect(isPlaying()).toBe(false);
    expect(replaceReplay).toHaveBeenLastCalledWith([]);
    expect(getLiveTrailCache(TOKEN, "traveler").snapshot().samples).toEqual([]);

    // A page that was already on its way must not bring the old session back.
    await release();
    await tick(5_000);
    expect(trail()).toEqual([]);
    expect(getLiveTrailCache(TOKEN, "traveler").snapshot().samples).toEqual([]);
  });

  it("empties a Follower's session when the server changes what the Follower may see", async () => {
    setupQueries({ allowFollowersTripPath: true });
    let authorization = "before";
    const useQuery = locationConvexReact.useQuery as unknown as Mock<(query: unknown, args: unknown) => unknown>;
    const answer = useQuery.getMockImplementation()!;
    useQuery.mockImplementation((query, args) =>
      query === tripcastApi.replayRoutes.manifest
        ? { revision: 0, ready: false, enabled: false, visible: true, cutoff: null, authorization, ended: false }
        : answer(query, args));
    mockReplayQueries({ breadcrumbs: crumbs(5) });
    const { rerender } = render(<TripMap token={TOKEN} role="follower" />);
    await startFromBeginning();
    expect(trail()).toHaveLength(5);

    authorization = "after";
    rerender(<TripMap token={TOKEN} role="follower" />);
    await settle();
    expect(trail()).toEqual([]);
    expect(isPlaying()).toBe(false);
    const moves = visited().length;
    await tick(5_000);
    expect(visited()).toHaveLength(moves);
  });

  it("starts a custom window at the cutoff when the window begins earlier, and a reset at the cutoff too", async () => {
    setupQueries(cutoffPreferences(CUTOFF));
    mockReplayQueries({ breadcrumbs: crumbs(9) });
    render(<TripMap token={TOKEN} role="traveler" />);
    await startFromBeginning();

    await click("Change replay date range");
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "2026-06-01T00:00" } });
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "2026-06-02T12:01" } });
    await click("Apply");
    expect(pageRequests().at(-1)).toEqual(expect.objectContaining({ startAt: CUTOFF, endAt: CUTOFF + 60_000 }));
    expect(trail()).toHaveLength(7);

    await click("Change replay date range");
    await click("Full trip");
    expect(pageRequests().at(-1)!.startAt).toBe(CUTOFF);
    expect(pageRequests().at(-1)!.endAt).toBeGreaterThan(CUTOFF + 60_000);
    expect(trail()).toHaveLength(9);
  });

  it("starts the finale at the cutoff", async () => {
    setupQueries(cutoffPreferences(CUTOFF));
    mockReplayQueries({ breadcrumbs: crumbs(5) });
    render(<TripMap token={TOKEN} role="traveler" finaleReplayActive />);
    await settle();
    expect(pageRequests().map((args) => args.startAt)).toEqual([CUTOFF]);
    expect(visited()).toEqual([0]);
  });

  it("starts the finale at the cutoff when an old resume point leads it", async () => {
    // A resume point from before resume points stored their source.
    localStorage.setItem(`tripcast.replay.lastPin.${TOKEN}`, JSON.stringify({ eventId: "story-2", index: 2 }));
    setupQueries(cutoffPreferences(CUTOFF));
    mockReplayQueries({
      stories: [0, 1, 2].map((i) => makeJournalEvent({ _id: `story-${i}`, occurredAt: CUTOFF + i * 10_000, lat: 10, lon: -i })),
    });
    const answer = convexQuery.getMockImplementation()!;
    convexQuery.mockImplementation((query: unknown, args: unknown) =>
      query === tripcastApi.journalEvents.resolveReplayResumeTarget
        ? Promise.resolve({ eventId: "story-2", occurredAt: CUTOFF + 20_000 })
        : answer(query, args));
    render(<TripMap token={TOKEN} role="traveler" finaleReplayActive />);
    await settle();
    expect(visited()).toEqual([2]);
    expect(pageRequests().length).toBeGreaterThan(0);
    for (const args of pageRequests()) expect(args.startAt).toBeGreaterThanOrEqual(CUTOFF);
  });
});
