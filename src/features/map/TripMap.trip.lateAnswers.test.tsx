// W6: the map shows the viewed trip. TripMap is never keyed by trip: a view change resets and rebinds it in place.

import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { tripcastApi, type CurrentTrip } from "../../convex/tripcastApi";
import { setNativePublishingTags } from "../../native/nativePublishingSignal";
import { getLiveTrailCache } from "./liveTrailCache";
import {
  tripState,
  mocks,
  voteReferenceLocations,
  TOKEN,
  AUTUMN,
  SUMMER,
  NO_TRIP,
  sample,
  AUTUMN_PIN,
  SUMMER_PIN,
  LIVE,
  following,
  viewingSummer,
  pinsByTrip,
  latestByTrip,
  useQueryMock,
  paginatedRequests,
  page,
  tripDeleteBreadcrumb as deleteBreadcrumb,
  renderMap,
  argsOf,
  tripIdsOf,
  pathCalls,
  lastPath,
  ids,
  travelerMarkers,
  accuracySources,
  cache,
  startTripReplay as startReplay,
  installTripHooks,
} from "./tripMapTestHarness";

vi.mock("convex/react", async () => (await import("./tripMapTestHarness")).tripConvexReact);
vi.mock("../../providers/BackgroundSaveProvider", () => ({
  useBackgroundSave: () => ({ saves: [], startSave: vi.fn(), retrySave: vi.fn(), dismissSave: vi.fn() }),
  BackgroundSaveProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./useTripPath", () => ({ useTripPath: vi.fn() }));
vi.mock("./usePendingTrail", () => ({ usePendingTrail: vi.fn() }));
vi.mock("./useLiveTrailPath", () => ({ useLiveTrailPath: vi.fn() }));
vi.mock("./useCloakingZones", () => ({ useCloakingZones: vi.fn() }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("../../native/locationWatcher", async () => (await import("./tripMapTestHarness")).tripLocationWatcherModule);
vi.mock("maplibre-gl", async () => (await import("./tripMapTestHarness")).tripMaplibreModule);
vi.mock("./AddCheckpointSheet", async () => (await import("./tripMapTestHarness")).tripCheckpointSheetModule);
vi.mock("./RouteVoteMapOverlay", async () => (await import("./tripMapTestHarness")).tripVoteOverlayModule);
vi.mock("./MissionMarkers", () => ({ default: () => null }));
vi.mock("../routevote/RouteVotePanel", async () => (await import("./tripMapTestHarness")).tripVotePanelModule);
vi.mock("../journal/JournalSheet", () => ({ default: () => <div data-testid="journal-sheet" /> }));
vi.mock("../travelfunds/TravelFundsSheet", async () => (await import("./tripMapTestHarness")).tripFundsSheetModule);

installTripHooks();

describe("TripMap late answers and edge cases across a view change", () => {
  const AUTUMN_TAGS = { tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch, tripTitle: AUTUMN.title };
  const summerIdsIn = (rows: unknown) => ids(rows).filter((id) => id.startsWith("summer"));

  it("drops a replay page that arrives after Return to current: the current trip's trail and cache stay clean", async () => {
    // 60 samples 10 s apart fill the initial buffer, so the next page is requested by the low-buffer prefetch.
    const firstPage = Array.from({ length: 60 }, (_, i) => sample(`summer-early-${i}`, 40.7 + i / 1_000, -74.0, 1_000 + i * 10_000));
    let resolveLatePage: (page: unknown) => void = () => {};
    tripState.breadcrumbPageFor = (tripId, args) => {
      if (tripId !== SUMMER.tripId) return Promise.resolve(page([], args));
      if ((args.paginationOpts?.cursor ?? null) === null) {
        return Promise.resolve({ ...page(firstPage, args), hasMore: true, reachedTrueEnd: false, continueCursor: "page-2" });
      }
      return new Promise((resolve) => { resolveLatePage = resolve; });
    };
    const map = renderMap(viewingSummer());
    await startReplay();
    await waitFor(() => {
      const cursors = argsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)
        .map((args) => (args as { paginationOpts?: { cursor?: string | null } }).paginationOpts?.cursor);
      expect(cursors).toContain("page-2");
    });

    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    const callsBefore = pathCalls().length;
    await act(async () => resolveLatePage({ ...page([sample("summer-late", 40.8, -74.1, 700_000)], {}), hasMore: false }));
    await act(async () => {});

    expect(summerIdsIn(cache(AUTUMN.tripId).snapshot().samples)).toEqual([]);
    for (const call of pathCalls().slice(callsBefore)) expect(summerIdsIn(call[6])).toEqual([]);
    await waitFor(() => expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument());
  });

  // The trip is part of the replay page-cache identity, so a view change ends the old session's resume search.
  it("stops searching for a resume point once the view changed", async () => {
    localStorage.setItem(
      `tripcast.replay.lastPin.${TOKEN}.${SUMMER.tripId}`,
      JSON.stringify({ version: 2, eventId: "summer-far", index: 500, occurredAt: 9_000_000, source: { mode: "beginning", endAt: 10_000_000 } }),
    );
    const firstPage = Array.from({ length: 60 }, (_, i) => sample(`summer-early-${i}`, 40.7 + i / 1_000, -74.0, 1_000 + i * 10_000));
    let resolveSecondPage: (page: unknown) => void = () => {};
    const cursors: Array<string | null> = [];
    tripState.breadcrumbPageFor = (tripId, args) => {
      const cursor = args.paginationOpts?.cursor ?? null;
      cursors.push(cursor);
      if (tripId !== SUMMER.tripId || cursor === "page-3") return Promise.resolve(page([], args));
      if (cursor === null) return Promise.resolve({ ...page(firstPage, args), hasMore: true, reachedTrueEnd: false, continueCursor: "page-2" });
      return new Promise((resolve) => { resolveSecondPage = resolve; });
    };
    const map = renderMap(viewingSummer());
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    await userEvent.click(await screen.findByRole("button", { name: /Continue where you left off/i }));
    await waitFor(() => expect(cursors).toContain("page-2"));

    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    const secondPage = Array.from({ length: 10 }, (_, i) => sample(`summer-mid-${i}`, 40.8, -74.1, 700_000 + i * 10_000));
    await act(async () => resolveSecondPage({ ...page(secondPage, {}), hasMore: true, reachedTrueEnd: false, continueCursor: "page-3" }));
    // Let every promise chain the late page started settle (a macrotask turn, not a wait on the clock).
    await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0); }));

    expect(cursors).not.toContain("page-3");
    expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument();
  });

  it("a breadcrumb delete that fails after Return to current does not restore the old trip's replay", async () => {
    let rejectDelete: (error: Error) => void = () => {};
    deleteBreadcrumb.mockImplementation(() => new Promise((_, reject) => { rejectDelete = reject; }));
    const map = renderMap(viewingSummer());
    await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);
    await waitFor(() => expect(deleteBreadcrumb).toHaveBeenCalled());

    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    const callsBefore = pathCalls().length;
    await act(async () => rejectDelete(new Error("offline")));
    await act(async () => {});

    expect(mocks.clearRouteRecord).not.toHaveBeenCalled();
    expect(summerIdsIn(cache(AUTUMN.tripId).snapshot().samples)).toEqual([]);
    for (const call of pathCalls().slice(callsBefore)) expect(summerIdsIn(call[6])).toEqual([]);
  });

  it("a view change closes an open breadcrumb delete confirmation", async () => {
    const map = renderMap(following());
    await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Delete trail sample?")).toBeInTheDocument();

    map.view(viewingSummer());

    await waitFor(() => expect(screen.queryByText(/Delete trail sample/)).not.toBeInTheDocument());
    expect(deleteBreadcrumb).not.toHaveBeenCalled();
  });

  it("the vote panel measures from today's position only on the shared trip", async () => {
    const map = renderMap(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    expect(voteReferenceLocations.length).toBeGreaterThan(0);
    expect(voteReferenceLocations.at(-1)).toBeNull();

    map.view(following());
    await waitFor(() => expect(voteReferenceLocations.at(-1)).toEqual(expect.objectContaining(LIVE)));
  });

  it("shows the live Traveler once the privately viewed trip becomes the shared trip (trip ids, not the viewing mode)", async () => {
    const map = renderMap(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    expect(travelerMarkers()).toHaveLength(0);

    const summerShared: CurrentTrip = { ...AUTUMN, tripId: SUMMER.tripId, title: SUMMER.title, publishingEpoch: 4 };
    map.view({ ...following(summerShared), viewingMode: "private" });

    await waitFor(() => expect(travelerMarkers().length).toBeGreaterThan(0));
    expect(accuracySources().length).toBeGreaterThan(0);
  });

  it("shows none of the old trip's pins while the new trip's pins are still loading", async () => {
    pinsByTrip[SUMMER.tripId] = undefined;
    const map = renderMap(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    const callsBefore = pathCalls().length;

    map.view(viewingSummer());

    await waitFor(() => expect(paginatedRequests.map((request) => request.args)).toContainEqual(
      { token: TOKEN, tripId: SUMMER.tripId },
    ));
    expect(pathCalls().length).toBeGreaterThan(callsBefore);
    for (const call of pathCalls().slice(callsBefore)) expect(call[1]).toEqual([]);
  });

  it("while the trip status is unknown on a tagged Traveler's device, today's trail cache is neither shown nor written", async () => {
    cache(null).replaceReplay([sample("legacy-trail", 47.6, -122.3, 500)]);
    // An untagged answer comes from the shared trip, which may not be the Legacy Trip.
    latestByTrip[NO_TRIP] = sample("shared-latest", 47.65, -122.35, 800);
    // The bridge remembers trip tags from the last session: multi-trip was on.
    setNativePublishingTags(AUTUMN_TAGS);
    const map = renderMap({ serverTripStatus: "loading" });
    await waitFor(() => expect(argsOf(useQueryMock, tripcastApi.liveTrail.getLatestLiveTrailSample)).toContainEqual({ token: TOKEN }));
    await act(async () => {});
    expect(ids(lastPath()[6])).toEqual([]);
    expect(ids(cache(null).snapshot().samples)).toEqual(["legacy-trail"]);

    // Failing on the same device: still unknown.
    map.view({ serverTripStatus: "unavailable" });
    await act(async () => {});
    expect(ids(lastPath()[6])).toEqual([]);
    expect(ids(cache(null).snapshot().samples)).toEqual(["legacy-trail"]);

    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    expect(ids(cache(null).snapshot().samples)).toEqual(["legacy-trail"]);
  });

  it("an untagged Traveler keeps today's trail cache while the status loads, never resolves (offline) or fails", async () => {
    cache(null).replaceReplay([sample("legacy-trail", 47.6, -122.3, 500)]);
    latestByTrip[NO_TRIP] = sample("legacy-latest", 47.65, -122.35, 800);
    const map = renderMap({ serverTripStatus: "loading" });
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["legacy-trail", "legacy-latest"]));
    expect(ids(cache(null).snapshot().samples)).toEqual(["legacy-trail", "legacy-latest"]);

    // Still loading on a later render (offline: it never resolves).
    map.view({ serverTripStatus: "loading" });
    await act(async () => {});
    expect(ids(lastPath()[6])).toEqual(["legacy-trail", "legacy-latest"]);
  });

  it("a Follower keeps today's trail cache while the status loads or never resolves", async () => {
    tripState.followerPreferencesValue = { visible: true, allowFollowersTripPath: true, liveTrailVisibleToFollowers: true };
    getLiveTrailCache(TOKEN, "follower").replaceReplay([sample("follower-trail", 47.6, -122.3, 500)]);
    const map = renderMap({ role: "follower", serverTripStatus: "loading" }, { role: "follower" });
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["follower-trail"]));

    map.view({ role: "follower", serverTripStatus: "loading" });
    await act(async () => {});
    expect(ids(lastPath()[6])).toEqual(["follower-trail"]);
  });

  it("restarts an open credits replay for the new trip after a view change", async () => {
    const map = renderMap(following(), { finale: true });
    await waitFor(() => expect(tripIdsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)).toContain(AUTUMN.tripId));
    mocks.query.mockClear();

    map.view(viewingSummer());

    await waitFor(() => expect(tripIdsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)).toContain(SUMMER.tripId));
    expect(tripIdsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)).not.toContain(AUTUMN.tripId);
    expect(await screen.findByRole("group", { name: "Trip Replay" })).toBeInTheDocument();
  });

  it("multi-trip disabled, and an older backend (failing, no remembered tags), keep today's trail cache", async () => {
    cache(null).replaceReplay([sample("legacy-trail", 47.6, -122.3, 500)]);
    latestByTrip[NO_TRIP] = sample("legacy-latest", 47.65, -122.35, 800);
    const map = renderMap({});
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["legacy-trail", "legacy-latest"]));
    expect(ids(cache(null).snapshot().samples)).toEqual(["legacy-trail", "legacy-latest"]);

    map.view({ serverTripStatus: "unavailable" });
    await act(async () => {});
    expect(ids(lastPath()[6])).toEqual(["legacy-trail", "legacy-latest"]);
  });
});
