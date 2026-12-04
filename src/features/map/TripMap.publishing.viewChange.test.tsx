// W6: the map shows the viewed trip. TripMap is never keyed by trip: a view change resets and rebinds it in place.

import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  mocks,
  TOKEN,
  AUTUMN,
  AUTUMN_PIN,
  SUMMER_PIN,
  LIVE,
  following,
  viewingSummer,
  tripUpdateTravelerLocation as updateTravelerLocation,
  tripRecordLiveTrailSample as recordLiveTrailSample,
  reopenTrip,
  emitFix,
  renderMap,
  lastPath,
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

describe("TripMap publishing across a view change", () => {
  it("never reconfigures the publishing bridge and keeps publishing with the shared trip's tags", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("VITE_CONVEX_URL", "https://example.invalid");
    mocks.isAdaptiveLocationAvailable.mockReturnValue(true);
    localStorage.setItem("tripcast.live-sharing.enabled", "true");
    const map = renderMap(following(), { withBridge: true });
    await waitFor(() => expect(mocks.configure).toHaveBeenCalled());
    await waitFor(() => expect(updateTravelerLocation).toHaveBeenCalledWith(
      expect.objectContaining({ tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch }),
    ));
    await waitFor(() => expect(recordLiveTrailSample).toHaveBeenCalled());
    const configured = mocks.configure.mock.calls.length;
    const recorded = recordLiveTrailSample.mock.calls.length;

    map.view(viewingSummer());
    await waitFor(() => expect(lastPath()[1]).toEqual([SUMMER_PIN]));
    // The GPS sampler keeps its state across the view change: the same spot again is not a new trail sample.
    act(() => emitFix(LIVE.lat, LIVE.lon));
    expect(recordLiveTrailSample).toHaveBeenCalledTimes(recorded);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    act(() => emitFix(47.7, -122.4));
    map.view(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));

    expect(mocks.configure).toHaveBeenCalledTimes(configured);
    await waitFor(() => expect(updateTravelerLocation).toHaveBeenCalledWith(
      expect.objectContaining({ lat: 47.7, lon: -122.4, tripId: AUTUMN.tripId, publishingEpoch: AUTUMN.publishingEpoch }),
    ));
    for (const [args] of updateTravelerLocation.mock.calls) expect(args).toHaveProperty("tripId", AUTUMN.tripId);
  });

  it("Reopen asks once, naming the shared trip, reopens it and does not start sharing", async () => {
    renderMap(following({ ...AUTUMN, lifecycle: "completed" }));
    fireEvent.click(screen.getByRole("button", { name: /Start sharing live location/i }));
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));

    expect(await screen.findByText("Reopen Autumn 2026?")).toBeInTheDocument();
    expect(reopenTrip).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reopen trip" }));

    await waitFor(() => expect(reopenTrip).toHaveBeenCalledWith({ token: TOKEN, tripId: AUTUMN.tripId }));
    expect(reopenTrip).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Autumn 2026 reopened. Tap Live to go live.")).toBeInTheDocument();
    expect(localStorage.getItem("tripcast.live-sharing.enabled")).not.toBe("true");
    expect(updateTravelerLocation).not.toHaveBeenCalled();
  });
});
