// W6: the map shows the viewed trip. TripMap is never keyed by trip: a view change resets and rebinds it in place.

import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { tripcastApi, type CheckpointMapPin } from "../../convex/tripcastApi";
import { setNativePublishingTags } from "../../native/nativePublishingSignal";
import {
  tripState,
  mocks,
  tripMarkerElements as markerElements,
  TOKEN,
  AUTUMN,
  SUMMER,
  pin,
  AUTUMN_PIN,
  following,
  viewingSummer,
  pinsByTrip,
  useQueryMock,
  paginatedRequests,
  loadMoreCalls,
  pinPagesAnswered,
  renderMap,
  argsOf,
  pathCalls,
  lastPath,
  ids,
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

describe("TripMap pages a trip's map pins", () => {
  // 450 pins, one per minute: three pages of 200, 200 and 50, newest created first.
  const manyPins = (prefix: string, lat: number) =>
    Array.from({ length: 450 }, (_, i) => ({ _id: `${prefix}-${i}`, lat: lat + i / 10_000, lon: -122.3, createdAt: 60_000 * (i + 1) }));
  const pinIds = (rows: unknown) => (rows as CheckpointMapPin[]).map((row) => row._id);

  it("asks for 200 pins of the viewed trip, paints the first page, then loads the rest until every pin shows once", async () => {
    pinsByTrip[AUTUMN.tripId] = manyPins("autumn", 47.6);
    pinPagesAnswered[AUTUMN.tripId] = 1;
    const map = renderMap(following());

    await waitFor(() => expect(lastPath()[1]).toHaveLength(200));
    expect(paginatedRequests[0]).toEqual({
      ref: tripcastApi.checkpoints.listTripMapPins,
      args: { token: TOKEN, tripId: AUTUMN.tripId },
      options: { initialNumItems: 200 },
    });
    // The newest 200, drawn in story order.
    expect(pinIds(lastPath()[1])).toEqual(Array.from({ length: 200 }, (_, i) => `autumn-${250 + i}`));
    // The camera's one-shot fit and launch centering run on the first page; later pages never move it again.
    const jumps = mocks.jumpTo.mock.calls.length;

    delete pinPagesAnswered[AUTUMN.tripId];
    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toHaveLength(450));
    expect(loadMoreCalls).toEqual([200, 200]);
    expect(pinIds(lastPath()[1])).toEqual(Array.from({ length: 450 }, (_, i) => `autumn-${i}`));
    expect(mocks.jumpTo.mock.calls.length).toBe(jumps);
    expect(mocks.fitBounds).not.toHaveBeenCalled();
  });

  it("shows each pin once when a shifted page boundary repeats a row", async () => {
    pinsByTrip[AUTUMN.tripId] = manyPins("autumn", 47.6);
    tripState.repeatAtPageBoundary = true;
    renderMap(following());

    await waitFor(() => expect(loadMoreCalls).toHaveLength(2));
    await waitFor(() => expect(new Set(pinIds(lastPath()[1])).size).toBe(450));
    expect(lastPath()[1]).toHaveLength(450);
  });

  it("drops the old trip's pages after a view change mid-load and pages the new trip from its first page", async () => {
    pinsByTrip[AUTUMN.tripId] = manyPins("autumn", 47.6);
    pinsByTrip[SUMMER.tripId] = manyPins("summer", 40.7);
    pinPagesAnswered[AUTUMN.tripId] = 1;
    const map = renderMap(following());
    await waitFor(() => expect(lastPath()[1]).toHaveLength(200));
    await waitFor(() => expect(loadMoreCalls).toEqual([200]));

    map.view(viewingSummer());
    // The old trip's later pages answer now: too late.
    delete pinPagesAnswered[AUTUMN.tripId];
    map.view(viewingSummer());

    await waitFor(() => expect(lastPath()[1]).toHaveLength(450));
    for (const call of pathCalls()) {
      const ids = pinIds(call[1]);
      expect(ids.some((id) => id.startsWith("summer")) && ids.some((id) => id.startsWith("autumn"))).toBe(false);
    }
    expect(pinIds(lastPath()[1]).every((id) => id.startsWith("summer"))).toBe(true);
    expect(paginatedRequests.map((request) => request.args)).toEqual([
      { token: TOKEN, tripId: AUTUMN.tripId },
      { token: TOKEN, tripId: SUMMER.tripId },
    ]);
    // One-shot fit on the new trip's first page.
    expect(mocks.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("keeps an open story detail while later pages arrive, and shows a new Story's pin without a reload", async () => {
    // The story's pin is the newest created, so it is on the first page.
    pinsByTrip[AUTUMN.tripId] = [...manyPins("autumn", 47.6), { ...AUTUMN_PIN, createdAt: 30_000_000 }];
    pinPagesAnswered[AUTUMN.tripId] = 1;
    const map = renderMap(following());
    await waitFor(() => expect(lastPath()[1]).toHaveLength(200));
    const pinMarker = markerElements.filter((el) => el.style.cursor === "pointer").at(-1)!;
    fireEvent.click(pinMarker);
    expect(await screen.findByText("Autumn story")).toBeInTheDocument();

    delete pinPagesAnswered[AUTUMN.tripId];
    const newStoryPin = pin("pin-new-story", 47.7, -122.2);
    // A new Story is the newest created: it lands on the (live) first page.
    pinsByTrip[AUTUMN.tripId] = [...pinsByTrip[AUTUMN.tripId]!, { ...newStoryPin, createdAt: 40_000_000 }];
    map.view(following());

    await waitFor(() => expect(lastPath()[1]).toHaveLength(452));
    expect(pinIds(lastPath()[1])).toContain("pin-new-story");
    expect(screen.getByText("Autumn story")).toBeInTheDocument();
  });

  it("orders pins with the same story time by creation, as listCheckpointMapPins does", async () => {
    // Pages arrive newest created first; two Stories backdated to the same moment keep creation order.
    pinsByTrip[AUTUMN.tripId] = [
      { _id: "made-first", lat: 47.6, lon: -122.3, happenedAt: 5_000, createdAt: 10_000 },
      { _id: "made-second", lat: 47.61, lon: -122.31, happenedAt: 5_000, createdAt: 20_000 },
    ];
    renderMap(following());

    await waitFor(() => expect(lastPath()[1]).toHaveLength(2));
    expect(pinIds(lastPath()[1])).toEqual(["made-first", "made-second"]);
  });

  it("at launch, a device that remembers trip tags reads no pins until the trip status is known", async () => {
    setNativePublishingTags({ tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch, tripTitle: AUTUMN.title });
    const map = renderMap({ serverTripStatus: "loading" });
    await act(async () => {});
    expect(new Set(argsOf(useQueryMock, tripcastApi.checkpoints.listCheckpointMapPins))).toEqual(new Set(["skip"]));
    expect(new Set(paginatedRequests.map((request) => request.args))).toEqual(new Set(["skip"]));

    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    expect(new Set(argsOf(useQueryMock, tripcastApi.checkpoints.listCheckpointMapPins))).toEqual(new Set(["skip"]));
  });

  it("at launch, untagged Travelers and Followers read pins as today while the trip status loads", async () => {
    const traveler = renderMap({ serverTripStatus: "loading" });
    await act(async () => {});
    expect(argsOf(useQueryMock, tripcastApi.checkpoints.listCheckpointMapPins)).toContainEqual({ token: TOKEN });
    traveler.unmount();
    useQueryMock.mockClear();

    tripState.followerPreferencesValue = { visible: true, allowFollowersTripPath: true, liveTrailVisibleToFollowers: true };
    renderMap({ role: "follower", serverTripStatus: "loading" }, { role: "follower" });
    await act(async () => {});
    const followerArgs = argsOf(useQueryMock, tripcastApi.checkpoints.listCheckpointMapPins);
    expect(followerArgs.length).toBeGreaterThan(0);
    for (const args of followerArgs) expect(args).toStrictEqual({ token: TOKEN });
  });

  it("Followers and multi-trip off keep today's unpaginated pin request exactly", () => {
    renderMap({});
    tripState.followerPreferencesValue = { visible: true, allowFollowersTripPath: true, liveTrailVisibleToFollowers: true };
    renderMap({ role: "follower", followerTrip: { tripId: AUTUMN.tripId, title: AUTUMN.title, lifecycle: "in_progress", isLegacy: false }, viewingTripId: AUTUMN.tripId, viewingTrip: { tripId: AUTUMN.tripId, title: AUTUMN.title } }, { role: "follower" });

    const pinArgs = argsOf(useQueryMock, tripcastApi.checkpoints.listCheckpointMapPins);
    expect(pinArgs.length).toBeGreaterThan(0);
    for (const args of pinArgs) expect(args).toStrictEqual({ token: TOKEN });
    expect(paginatedRequests.map((request) => request.args)).toEqual(["skip", "skip"]);
  });
});
