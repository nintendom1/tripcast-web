// W6: the map shows the viewed trip. TripMap is never keyed by trip: a view change resets and rebinds it in place.

import React from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { tripcastApi } from "../../convex/tripcastApi";
import { usePendingTrail } from "./usePendingTrail";
import {
  mocks,
  tripMapInstances as mapInstances,
  voteOverlayOrigins,
  checkpointSheetCoordinates,
  TOKEN,
  AUTUMN,
  SUMMER,
  pin,
  sample,
  AUTUMN_PIN,
  SUMMER_PIN,
  LIVE,
  following,
  viewingSummer,
  pinsByTrip,
  latestByTrip,
  breadcrumbsByTrip,
  emitFix,
  renderMap,
  argsOf,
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

describe("TripMap Funds sheet containment", () => {
  it("a failing Funds sheet shows an error card with Close inside the sheet and keeps the screen", async () => {
    mocks.fundsSheetThrows = true;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderMap(following());

    await userEvent.click(await screen.findByRole("button", { name: /^Funds\./ }));

    const sheet = await waitFor(() => {
      const found = document.querySelector<HTMLElement>("[data-role=travel-funds-sheet]");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    const card = await within(sheet).findByRole("alert");
    expect(card).toHaveTextContent("Travel Funds hit a problem.");
    expect(screen.queryByText("TripCast hit a problem.")).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /^close$/i }));
    await waitFor(() => expect(document.querySelector("[data-role=travel-funds-sheet]")).toBeNull());
    expect(screen.getByRole("button", { name: "Replay" })).toBeInTheDocument();
    consoleError.mockRestore();
  });
});

describe("TripMap private view and the live Traveler", () => {
  it("private view renders no live marker, accuracy circle, device trail or live origin; returning restores them", async () => {
    mocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    mocks.snapshot.mockResolvedValue({
      queueRevision: 1,
      points: [
        { clientSampleId: "device-ack", lat: 47.63, lon: -122.35, sampledAt: 2_000, status: "acknowledged" },
        { clientSampleId: "device-pending", lat: 47.64, lon: -122.36, sampledAt: 3_000, status: "pending" },
      ],
    });
    const map = renderMap(viewingSummer());
    await waitFor(() => expect(mocks.snapshot).toHaveBeenCalled());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));

    expect(travelerMarkers()).toHaveLength(0);
    expect(accuracySources()).toHaveLength(0);
    for (const call of pathCalls()) expect((call[6] as Array<{ sampledAt: number }>).map((row) => row.sampledAt)).not.toContain(2_000);
    for (const call of vi.mocked(usePendingTrail).mock.calls) expect(call[1]).toEqual([]);
    expect(voteOverlayOrigins.at(-1)).toEqual({ lat: SUMMER_PIN.lat, lon: SUMMER_PIN.lon });
    // Launch centering never jumps a private view to today's position.
    expect(mocks.jumpTo).not.toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] }));

    map.view(following());

    await waitFor(() => expect(travelerMarkers().length).toBeGreaterThan(0));
    expect(accuracySources().length).toBeGreaterThan(0);
    await waitFor(() => {
      expect((lastPath()[6] as Array<{ sampledAt: number }>).map((row) => row.sampledAt)).toContain(2_000);
      expect(vi.mocked(usePendingTrail).mock.calls.at(-1)![1]).toEqual([expect.objectContaining({ clientSampleId: "device-pending" })]);
    });
    expect(voteOverlayOrigins.at(-1)).toEqual(expect.objectContaining(LIVE));
  });

  it("drops the follow camera on a private view, never follows or centers on today's position there, and moves to the trip once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    const map = renderMap(following());
    await waitFor(() => expect(mocks.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] })));
    await waitFor(() => expect(lastPath()[2]).toEqual(expect.objectContaining(LIVE)));
    mocks.easeTo.mockClear();
    // Past the window in which a repeated ease to the same spot is suppressed.
    vi.setSystemTime(Date.now() + 1_000);

    map.view(viewingSummer());
    await waitFor(() => expect(mocks.fitBounds).toHaveBeenCalledTimes(1));
    expect(mocks.easeTo).not.toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] }));
    expect(mocks.fitBounds).toHaveBeenCalledWith(
      [[SUMMER_PIN.lon, SUMMER_PIN.lat], [SUMMER_PIN.lon, SUMMER_PIN.lat]],
      expect.objectContaining({ animate: false }),
    );
    expect(lastPath()[2]).toBeNull();

    mocks.easeTo.mockClear();
    act(() => emitFix(47.7, -122.4));
    fireEvent.click(screen.getByRole("button", { name: "Center map on traveler" }));

    expect(mocks.easeTo).not.toHaveBeenCalledWith(expect.objectContaining({ center: [-122.4, 47.7] }));
    expect(mocks.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [SUMMER_PIN.lon, SUMMER_PIN.lat] }));
    pinsByTrip[SUMMER.tripId] = [SUMMER_PIN, pin("pin-summer-2", 40.8, -74.1)];
    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toHaveLength(2));
    expect(mocks.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("the first trip id after the trip state loads is not a view change", async () => {
    const map = renderMap({ serverTripStatus: "loading" });
    await waitFor(() => expect(mocks.jumpTo).toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] })));
    mocks.easeTo.mockClear();

    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    act(() => emitFix(47.7, -122.4));

    expect(mocks.fitBounds).not.toHaveBeenCalled();
    // Still following the Traveler from launch.
    await waitFor(() => expect(mocks.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.4, 47.7] })));
  });

  it("Check In uses today's position only on the shared trip; a private view picks the spot on the map", async () => {
    const privateMap = renderMap(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /check in/i }));
    expect(checkpointSheetCoordinates.at(-1)).toBeNull();
    expect(mocks.easeTo).not.toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] }));
    privateMap.unmount();

    renderMap(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /check in/i }));
    expect(checkpointSheetCoordinates.at(-1)).toEqual(expect.objectContaining(LIVE));
  });

  it("a user pan before the new trip's pins arrive cancels the move to them", async () => {
    pinsByTrip[SUMMER.tripId] = undefined;
    const map = renderMap(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));

    map.view(viewingSummer());
    act(() => mapInstances[0].handlers.dragstart?.());
    pinsByTrip[SUMMER.tripId] = [SUMMER_PIN];
    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));

    expect(mocks.fitBounds).not.toHaveBeenCalled();
  });

  it("does not restore the follow camera onto a private view after the app resumes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let visibility: DocumentVisibilityState = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
    const map = renderMap(following());
    await waitFor(() => expect(mocks.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] })));
    act(() => mapInstances[0].handlers.dragstart?.());
    map.view(viewingSummer());
    mocks.easeTo.mockClear();
    // Inside the 2 s restore grace, past the window in which a repeated ease to the same spot is suppressed.
    vi.setSystemTime(Date.now() + 1_000);

    visibility = "hidden";
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    visibility = "visible";
    act(() => void document.dispatchEvent(new Event("visibilitychange")));

    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    expect(mocks.easeTo).not.toHaveBeenCalledWith(expect.objectContaining({ center: [LIVE.lon, LIVE.lat] }));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  });

  it("fills the shared trip's live trail with the stored samples it missed, never in Replay or a private view", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now();
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    // One upload batch: the latest-sample subscription carries only its newest point.
    const stored = [4, 3, 2, 1].map((ago) => sample(`autumn-live-${ago}`, 47.6 + ago / 1_000, -122.3, now - ago * 10_000));
    latestByTrip[AUTUMN.tripId] = stored[3];
    breadcrumbsByTrip[AUTUMN.tripId] = stored;
    const backfills = () => argsOf(mocks.query, tripcastApi.liveTrail.listReplayLiveTrailSamples)
      .filter((args) => (args as { paginationOpts: { numItems: number } }).paginationOpts.numItems === 100);
    const map = renderMap(following());

    await waitFor(() => expect(ids(lastPath()[6])).toEqual(ids(stored)));
    expect(backfills()).toEqual([{
      token: TOKEN,
      tripId: AUTUMN.tripId,
      paginationOpts: { numItems: 100, cursor: null },
      startAt: now - 6 * 3_600_000,
      direction: "desc",
    }]);

    // A minute later (past the 60 s limit): a return to the foreground in Replay, then a private view, read nothing.
    vi.setSystemTime(now + 60_000);
    await startReplay();
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(backfills()).toHaveLength(1);
    expect(ids(cache(SUMMER.tripId).snapshot().samples)).toEqual([]);
  });
});
