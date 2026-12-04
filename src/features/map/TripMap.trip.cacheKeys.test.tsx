// W6: the map shows the viewed trip. TripMap is never keyed by trip: a view change resets and rebinds it in place.

import React from "react";
import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { tripcastApi, type CurrentTrip } from "../../convex/tripcastApi";
import { TripContextProvider, useTripContext } from "../../providers/TripContextProvider";
import { type TripContextValue } from "../trips/tripTypes";
import TripMap from "./TripMap";
import ReplayDateRangeSheet, { lastCustomRangeKey } from "./ReplayDateRangeSheet";
import { getLiveTrailCache } from "./liveTrailCache";
import {
  tripState,
  mocks,
  TOKEN,
  AUTUMN,
  SUMMER,
  LEGACY,
  NO_TRIP,
  sample,
  AUTUMN_PIN,
  SUMMER_PIN,
  following,
  viewingSummer,
  pinsByTrip,
  useQueryMock,
  breadcrumbsByTrip,
  renderMap,
  argsOf,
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

describe("TripMap trip-keyed client state", () => {
  const resume = (eventId: string) =>
    JSON.stringify({ version: 2, eventId, index: 0, occurredAt: 1_000, source: { mode: "beginning", endAt: 10_000 } });
  const continueButton = () => screen.findByRole("button", { name: /Continue where you left off/i });

  it("the Legacy Trip keeps today's trail cache and replay resume keys", async () => {
    cache(null).replaceReplay([sample("legacy-trail", 47.6, -122.3, 500)]);
    cache(LEGACY.tripId).replaceReplay([sample("keyed-trail", 47.6, -122.3, 600)]);
    localStorage.setItem(`tripcast.replay.lastPin.${TOKEN}`, resume("legacy-story"));
    renderMap(following(LEGACY));

    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["legacy-trail"]));
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(await continueButton()).toBeEnabled();
  });

  it("the Legacy Trip viewed privately after another trip became shared keeps today's trail cache (real provider)", async () => {
    cache(null).replaceReplay([sample("legacy-trail", 47.6, -122.3, 500)]);
    cache(LEGACY.tripId).replaceReplay([sample("keyed-trail", 47.6, -122.3, 600)]);
    cache(AUTUMN.tripId).replaceReplay([sample("autumn-trail", 47.6, -122.3, 700)]);
    cache(SUMMER.tripId).replaceReplay([sample("summer-trail", 40.7, -74.0, 800)]);
    let shared: CurrentTrip = LEGACY;
    const answer = useQueryMock.getMockImplementation()!;
    useQueryMock.mockImplementation((query, args) =>
      query === tripcastApi.trips.getCurrentTrip && args !== "skip" ? shared : answer(query, args));
    let context: ReturnType<typeof useTripContext> | null = null;
    function Probe() {
      context = useTripContext();
      return null;
    }
    // A new element per render, so the provider re-renders and reads the new shared trip.
    const ui = () => (
      <TripContextProvider token={TOKEN} role="traveler">
        <Probe />
        <TripMap token={TOKEN} role="traveler" finaleReplayActive={false} />
      </TripContextProvider>
    );
    const view = rtlRender(ui());
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["legacy-trail"]));
    shared = AUTUMN;
    view.rerender(ui());
    await waitFor(() => expect(context?.viewingTripId).toBe(AUTUMN.tripId));
    // Only the Legacy Trip keeps today's key: the new shared trip and another private trip use their own.
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["autumn-trail"]));
    act(() => context!.openPrivately({ tripId: LEGACY.tripId, title: LEGACY.title }));
    await waitFor(() => expect(lastPath()[1]).toEqual([]));
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["legacy-trail"]));
    expect(ids(lastPath()[6])).not.toContain("keyed-trail");
    act(() => context!.openPrivately(SUMMER));
    await waitFor(() => expect(ids(lastPath()[6])).toEqual(["summer-trail"]));
  });

  it("keeps two trips' trail caches and replay resume points apart", async () => {
    cache(null).replaceReplay([sample("legacy-trail", 47.6, -122.3, 500)]);
    localStorage.setItem(`tripcast.replay.lastPin.${TOKEN}.${SUMMER.tripId}`, resume("summer-story"));
    const map = renderMap(following());
    await waitFor(() => expect(lastPath()[1]).toEqual([AUTUMN_PIN]));
    expect(ids(lastPath()[6])).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(await continueButton()).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /Start from beginning/i }));
    await waitFor(() => expect(localStorage.getItem(`tripcast.replay.lastPin.${TOKEN}.${AUTUMN.tripId}`)).toContain("autumn-crumb"));
    expect(localStorage.getItem(`tripcast.replay.lastPin.${TOKEN}`)).toBeNull();

    map.view(viewingSummer());
    await waitFor(() => expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(await continueButton()).toBeEnabled();
    expect(localStorage.getItem(`tripcast.replay.lastPin.${TOKEN}.${SUMMER.tripId}`)).toContain("summer-story");
  });

  it("remembers the last custom replay range per trip; the Legacy Trip and no trip use today's key", async () => {
    const DAY = Date.UTC(2026, 6, 1);
    localStorage.setItem(lastCustomRangeKey(), JSON.stringify({ startAt: DAY, endAt: DAY + 3_600_000 }));
    localStorage.setItem(lastCustomRangeKey(SUMMER.tripId), JSON.stringify({ startAt: DAY + 86_400_000, endAt: DAY + 90_000_000 }));
    const props = { open: true, bounds: null, window: null, timeZone: "UTC", onApply: vi.fn(), onReset: vi.fn(), onClose: vi.fn() };

    const summer = rtlRender(<ReplayDateRangeSheet {...props} tripKey={SUMMER.tripId} />);
    expect(await screen.findByDisplayValue("2026-07-02T00:00")).toBeInTheDocument();
    summer.unmount();
    const autumn = rtlRender(<ReplayDateRangeSheet {...props} tripKey={AUTUMN.tripId} />);
    expect(screen.queryByDisplayValue("2026-07-01T00:00")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "2026-08-01T10:00" } });
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "2026-08-01T12:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(JSON.parse(localStorage.getItem(lastCustomRangeKey(AUTUMN.tripId))!)).toEqual({
      startAt: Date.UTC(2026, 7, 1, 10),
      endAt: Date.UTC(2026, 7, 1, 12),
    });
    autumn.unmount();
    rtlRender(<ReplayDateRangeSheet {...props} tripKey={null} />);
    expect(await screen.findByDisplayValue("2026-07-01T00:00")).toBeInTheDocument();
    expect(lastCustomRangeKey(null)).toBe("tripcast.replay.lastCustomRange");
  });
});

describe("TripMap for a Follower at a shared-trip switch", () => {
  const effective = (trip: { tripId: string; title: string }) =>
    ({ tripId: trip.tripId, title: trip.title, lifecycle: "in_progress" as const, isLegacy: false });
  const followerOf = (trip: { tripId: string; title: string }): Partial<TripContextValue> => ({
    role: "follower",
    followerTrip: effective(trip),
    viewingMode: "follow_current",
    viewingTripId: trip.tripId,
    viewingTrip: { tripId: trip.tripId, title: trip.title },
  });
  const followerCache = (tripKey: string) => getLiveTrailCache(TOKEN, "follower", tripKey);

  it("clears the old trip's pins, trail and replay, loads the new trip's, and keeps every request's shape", async () => {
    tripState.followerPreferencesValue = { visible: true, allowFollowersTripPath: true, liveTrailVisibleToFollowers: true };
    // A Follower never sends a trip id: the server answers for the trip it follows.
    pinsByTrip[NO_TRIP] = [AUTUMN_PIN];
    breadcrumbsByTrip[NO_TRIP] = breadcrumbsByTrip[AUTUMN.tripId];
    followerCache(AUTUMN.tripId).replaceReplay([sample("autumn-trail", 47.6, -122.3, 500)]);
    followerCache(SUMMER.tripId).replaceReplay([sample("summer-trail", 40.7, -74.0, 600)]);
    const map = renderMap(followerOf(AUTUMN), { role: "follower" });
    await waitFor(() => {
      expect(lastPath()[1]).toEqual([AUTUMN_PIN]);
      expect(ids(lastPath()[6])).toEqual(["autumn-trail"]);
    });
    await startReplay();

    pinsByTrip[NO_TRIP] = [SUMMER_PIN];
    breadcrumbsByTrip[NO_TRIP] = breadcrumbsByTrip[SUMMER.tripId];
    map.view(followerOf(SUMMER));

    await waitFor(() => expect(screen.queryByRole("group", { name: "Trip Replay" })).not.toBeInTheDocument());
    await waitFor(() => {
      expect(lastPath()[1]).toEqual([SUMMER_PIN]);
      expect(ids(lastPath()[6])).toEqual(["summer-trail"]);
    });
    expect(ids(followerCache(SUMMER.tripId).snapshot().samples)).toEqual(["summer-trail"]);
    expect(ids(followerCache(AUTUMN.tripId).snapshot().replay)).toEqual(["autumn-crumb-1", "autumn-crumb-2"]);
    for (const ref of [
      tripcastApi.checkpoints.listCheckpointMapPins,
      tripcastApi.liveTrail.getLatestLiveTrailSample,
      tripcastApi.replayRoutes.manifest,
    ]) {
      for (const args of argsOf(useQueryMock, ref)) expect(args).toStrictEqual({ token: TOKEN });
    }
    for (const ref of [tripcastApi.replayRoutes.manifest, tripcastApi.liveTrail.listReplayLiveTrailSamples]) {
      for (const args of argsOf(mocks.query, ref)) expect(args).not.toHaveProperty("tripId");
    }
  });
});
