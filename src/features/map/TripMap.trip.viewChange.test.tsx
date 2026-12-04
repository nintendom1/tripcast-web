// W6: the map shows the viewed trip. TripMap is never keyed by trip: a view change resets and rebinds it in place.

import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { tripcastApi, type CheckpointMapPin, type JournalEvent } from "../../convex/tripcastApi";
import { useTripPath } from "./useTripPath";
import {
  tripState,
  mocks,
  tripMarkerElements as markerElements,
  TOKEN,
  AUTUMN,
  SUMMER,
  sample,
  AUTUMN_PIN,
  SUMMER_PIN,
  AUTUMN_STORY,
  SUMMER_STORY,
  following,
  viewingSummer,
  latestByTrip,
  journalByTrip,
  useQueryMock,
  paginatedRequests,
  MANIFEST,
  tripDeleteBreadcrumb as deleteBreadcrumb,
  renderMap,
  argsOf,
  tripIdsOf,
  pathCalls,
  lastPath,
  ids,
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

describe("TripMap follows the viewed trip", () => {
  it("reads follow the viewed trip; the publisher's reads and the phone's missions stay on the shared trip", async () => {
    mocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    tripState.nativeMysteryRevision = { revision: 7 };
    renderMap(viewingSummer());

    await waitFor(() => {
      expect(tripIdsOf(mocks.query, tripcastApi.mysteryMissions.travelerGetNativeMysteryMissionSync)).toEqual([AUTUMN.tripId]);
    });
    expect(paginatedRequests.map((request) => request.args)).toContainEqual({ token: TOKEN, tripId: SUMMER.tripId });
    expect(new Set(argsOf(useQueryMock, tripcastApi.checkpoints.listCheckpointMapPins))).toEqual(new Set(["skip"]));
    expect(argsOf(useQueryMock, tripcastApi.messages.listMessages)).toContainEqual({ token: TOKEN, tripId: SUMMER.tripId });
    expect(new Set(tripIdsOf(useQueryMock, tripcastApi.liveTrail.travelerGetLiveTrailStatus))).toEqual(new Set([AUTUMN.tripId]));
    expect(new Set(tripIdsOf(useQueryMock, tripcastApi.liveTrail.getLatestLiveTrailSample))).toEqual(new Set([AUTUMN.tripId]));
  });

  it("multi-trip off: every read is exactly today's request (no trip id)", () => {
    renderMap({});
    for (const ref of [
      tripcastApi.checkpoints.listCheckpointMapPins,
      tripcastApi.liveTrail.travelerGetLiveTrailStatus,
      tripcastApi.liveTrail.getLatestLiveTrailSample,
      tripcastApi.replayRoutes.manifest,
    ]) {
      expect(argsOf(useQueryMock, ref).length).toBeGreaterThan(0);
      for (const args of argsOf(useQueryMock, ref)) expect(args).toStrictEqual({ token: TOKEN });
    }
  });

  it("a view change swaps pins and trail to the new trip and never renders the old trip's trail with it", async () => {
    cache(AUTUMN.tripId).replaceReplay([sample("autumn-trail", 47.6, -122.3, 500)]);
    cache(SUMMER.tripId).replaceReplay([sample("summer-trail", 40.7, -74.0, 600)]);
    // The latest sample is the shared trip's (Autumn) in both views; it never joins Summer's trail.
    latestByTrip[AUTUMN.tripId] = sample("autumn-latest", 47.61, -122.31, 700);
    const map = renderMap(following());
    await waitFor(() => {
      expect(lastPath()[1]).toEqual([AUTUMN_PIN]);
      expect(ids(lastPath()[6])).toEqual(["autumn-trail", "autumn-latest"]);
    });
    vi.mocked(useTripPath).mockClear();

    map.view(viewingSummer());

    await waitFor(() => {
      expect(lastPath()[1]).toEqual([SUMMER_PIN]);
      expect(ids(lastPath()[6])).toEqual(["summer-trail"]);
    });
    for (const call of pathCalls()) {
      if ((call[1] as CheckpointMapPin[]).some((row) => row._id === SUMMER_PIN._id)) {
        expect(ids(call[6])).not.toContain("autumn-trail");
      }
    }
    expect(ids(cache(SUMMER.tripId).snapshot().samples)).toEqual(["summer-trail"]);
    expect(ids(cache(AUTUMN.tripId).snapshot().samples)).toEqual(["autumn-trail", "autumn-latest"]);
  });

  it("a view change stops the old trip's replay, keeps its breadcrumbs out of the new trip's cache, and replays the new trip", async () => {
    cache(SUMMER.tripId).replaceReplay([sample("summer-trail", 40.7, -74.0, 600)]);
    const map = renderMap(following());
    await startReplay();
    await waitFor(() => expect(ids(cache(AUTUMN.tripId).snapshot().replay)).toEqual(["autumn-crumb-1", "autumn-crumb-2"]));

    map.view(viewingSummer());

    await waitFor(() => expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    expect(ids(cache(SUMMER.tripId).snapshot().samples)).toEqual(["summer-trail"]);
    expect(ids(cache(AUTUMN.tripId).snapshot().replay)).toEqual(["autumn-crumb-1", "autumn-crumb-2"]);

    mocks.query.mockClear();
    await startReplay();
    const pagedTrips = tripIdsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples);
    expect(pagedTrips.length).toBeGreaterThan(0);
    expect(new Set(pagedTrips)).toEqual(new Set([SUMMER.tripId]));
  });

  it("a breadcrumb deleted in a replay after a view change is deleted from the trip shown, which the confirmation names", async () => {
    const map = renderMap(following());
    await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Delete trail sample?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep" }));

    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));

    await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Delete trail sample from Summer 2026?")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);

    await waitFor(() => expect(deleteBreadcrumb).toHaveBeenCalledWith({
      token: TOKEN,
      sampleIds: ["summer-crumb-1"],
      tripId: SUMMER.tripId,
    }));
  });

  it("a breadcrumb deleted in Replay leaves the phone's route record of its trip, only after the server delete succeeded", async () => {
    let resolveDelete: (value: unknown) => void = () => {};
    deleteBreadcrumb.mockImplementationOnce(() => new Promise((resolve) => { resolveDelete = resolve; }));
    mocks.clearRouteRecord.mockRejectedValueOnce(new Error("UNIMPLEMENTED"));
    renderMap(viewingSummer());
    await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /pause replay/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Delete" }).at(-1)!);
    await waitFor(() => expect(deleteBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ sampleIds: ["summer-crumb-1"] })));
    expect(mocks.clearRouteRecord).not.toHaveBeenCalled();

    await act(async () => resolveDelete({ deleted: 1 }));

    expect(mocks.clearRouteRecord).toHaveBeenCalledExactlyOnceWith({ tripId: SUMMER.tripId, sampledAt: [2_000] });
    // The ignored rejection rolls nothing back.
    expect(screen.getByRole("group", { name: "Trip Replay" })).toBeInTheDocument();
    expect(screen.queryByText(/Delete trail sample/)).not.toBeInTheDocument();
  });

  it("ignores a story pin answer that arrives after the view changed, then opens the new trip's pins", async () => {
    let resolveLate: (event: JournalEvent | null) => void = () => {};
    let deferAutumn = false;
    tripState.storyByCheckpoint = (checkpointId) => {
      if (checkpointId !== AUTUMN_PIN._id) return Promise.resolve(SUMMER_STORY);
      if (!deferAutumn) return Promise.resolve(AUTUMN_STORY);
      return new Promise((resolve) => { resolveLate = resolve; });
    };
    const pinMarker = () => markerElements.filter((el) => el.style.cursor === "pointer").at(-1)!;
    const map = renderMap(following());
    await waitFor(() => expect(markerElements.some((el) => el.style.cursor === "pointer")).toBe(true));
    fireEvent.click(pinMarker());
    expect(await screen.findByText("Autumn story")).toBeInTheDocument();
    deferAutumn = true;
    fireEvent.click(pinMarker());

    // Right after the change the new trip's journal is still loading, when a stale story would show as a fallback.
    journalByTrip[SUMMER.tripId] = undefined;
    map.view(viewingSummer());
    await waitFor(() => expect(screen.queryByText("Autumn story")).not.toBeInTheDocument());
    const journalReadsBefore = argsOf(useQueryMock, tripcastApi.journalEvents.listJournalEvents).length;
    await act(async () => resolveLate(AUTUMN_STORY));

    // A story selection would subscribe the journal; the late answer must leave the selection empty.
    expect(argsOf(useQueryMock, tripcastApi.journalEvents.listJournalEvents).slice(journalReadsBefore)).not.toContainEqual(
      expect.objectContaining({ token: TOKEN }),
    );
    expect(screen.queryByText("Autumn story")).not.toBeInTheDocument();

    journalByTrip[SUMMER.tripId] = [SUMMER_STORY];
    map.view(viewingSummer());
    fireEvent.click(pinMarker());
    expect(await screen.findByText("Summer story")).toBeInTheDocument();
    expect(argsOf(mocks.query, tripcastApi.journalEvents.getStoryEventByCheckpoint)).toContainEqual(
      { token: TOKEN, checkpointId: SUMMER_PIN._id, tripId: SUMMER.tripId },
    );
  });

  it("does not start the old trip's replay when its manifest arrives after the view changed", async () => {
    let resolveManifest: (manifest: unknown) => void = () => {};
    let deferred = false;
    tripState.manifestFor = (tripId) => {
      if (tripId !== AUTUMN.tripId || deferred) return Promise.resolve(MANIFEST);
      deferred = true;
      return new Promise((resolve) => { resolveManifest = resolve; });
    };
    const map = renderMap(following());
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    await userEvent.click(await screen.findByRole("button", { name: /Start from beginning/i }));

    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    await act(async () => resolveManifest(MANIFEST));

    expect(argsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)).toEqual([]);
    expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument();
  });

  it("does not continue the old trip's replay when its resume point arrives after the view changed", async () => {
    let resolveResume: (target: unknown) => void = () => {};
    tripState.resumeTargetFor = (tripId) =>
      tripId === AUTUMN.tripId ? new Promise((resolve) => { resolveResume = resolve; }) : Promise.resolve(null);
    localStorage.setItem(
      `tripcast.replay.lastPin.${TOKEN}.${AUTUMN.tripId}`,
      JSON.stringify({ version: 2, eventId: "autumn-crumb-2", index: 1, occurredAt: 9_000, source: { mode: "beginning", endAt: 10_000 } }),
    );
    const map = renderMap(following());
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    await userEvent.click(await screen.findByRole("button", { name: /Continue where you left off/i }));
    await waitFor(() => expect(argsOf(mocks.query, tripcastApi.journalEvents.resolveReplayResumeTarget)).toHaveLength(1));

    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    await act(async () => resolveResume({ eventId: "autumn-crumb-2", occurredAt: 9_000 }));
    await act(async () => {});

    expect(argsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)).toEqual([]);
    expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument();
  });

  it("reports a privately viewed trip that no longer exists when its replay fails with trip_not_found", async () => {
    const reportTripUnavailable = vi.fn();
    tripState.manifestFor = async () => {
      throw Object.assign(new Error("[trip_not_found]"), { data: { code: "trip_not_found", message: "Trip not found" } });
    };
    renderMap(viewingSummer({ reportTripUnavailable }));
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    await userEvent.click(await screen.findByRole("button", { name: /Start from beginning/i }));

    await waitFor(() => expect(reportTripUnavailable).toHaveBeenCalledWith(SUMMER.tripId));
  });
});
