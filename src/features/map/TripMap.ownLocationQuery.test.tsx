// The Traveler reads the server position only without a current device fix. Every coordinate here is synthetic.

import React from "react";
import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TripMap from "./TripMap";
import { tripcastApi } from "../../convex/tripcastApi";
import {
  BASE,
  deliver,
  geolocationWatchPosition,
  getTravelerMarker,
  installLocationHooks,
  locationConvexReact,
  movedNorth,
  render,
  setupQueries,
  state,
  viewingSummer,
} from "./tripMapTestHarness";

vi.mock("convex/react", async () => (await import("./tripMapTestHarness")).locationConvexReact);
vi.mock("../../providers/BackgroundSaveProvider", () => ({
  useBackgroundSave: () => ({ saves: [], startSave: vi.fn(), retrySave: vi.fn(), dismissSave: vi.fn() }),
  BackgroundSaveProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./useTripPath", () => ({ useTripPath: vi.fn() }));
vi.mock("./useLiveTrailPath", () => ({ useLiveTrailPath: vi.fn() }));
vi.mock("./useCloakingZones", () => ({ useCloakingZones: vi.fn() }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("../../native/locationWatcher", async () => (await import("./tripMapTestHarness")).locationWatcherModule);
// The harness map, with each marker's position written onto its element.
vi.mock("maplibre-gl", async () => {
  const base = (await import("./tripMapTestHarness")).createLocationMaplibre();
  class Marker extends base.Marker {
    constructor(options?: { element?: HTMLElement }) {
      super(options);
      this.setLngLat = vi.fn((...args: unknown[]) => {
        this.getElement().dataset.lngLat = JSON.stringify(args[0]);
        return this;
      });
    }
  }
  return { default: { ...base.default, Marker }, Marker };
});
vi.mock("./AddCheckpointSheet", async () => (await import("./tripMapTestHarness")).locationCheckpointSheetModule);
vi.mock("./RouteVoteMapOverlay", () => ({ default: () => null }));
vi.mock("./MissionMarkers", () => ({ default: () => null }));
vi.mock("../journal/JournalSheet", () => ({ default: () => <div data-testid="journal-sheet" /> }));
vi.mock("../travelfunds/TravelFundsSheet", () => ({ default: () => <div data-testid="funds-sheet" /> }));

installLocationHooks();

const SERVER = { lat: 47.7, lon: -122.4, isSharing: true as const };
const DEVICE = movedNorth(0, 9);
const FRESH_MS = 2 * 60_000;

function mount(role: "traveler" | "follower") {
  vi.useFakeTimers();
  state.watchers = [];
  geolocationWatchPosition.mockImplementation((onSuccess) => {
    state.watchers.push(onSuccess);
    return state.watchers.length;
  });
  setupQueries({ travelerLocation: SERVER });
  // Like the real client, a skipped query returns nothing.
  const answer = locationConvexReact.useQuery.getMockImplementation() as (query: unknown, args: unknown) => unknown;
  locationConvexReact.useQuery.mockImplementation(((query: unknown, args: unknown) =>
    args === "skip" ? undefined : answer(query, args)) as never);
  render(<TripMap token="test-token" role={role} />);
}

/** The args of the latest render's server-position read. */
const locationArgs = () =>
  (locationConvexReact.useQuery.mock.calls as unknown as Array<[unknown, unknown]>)
    .filter(([query]) => query === tripcastApi.travelerLocations.getTravelerLocation)
    .at(-1)![1];
const dot = () => {
  const lngLat = getTravelerMarker()?.dataset.lngLat;
  return lngLat ? JSON.parse(lngLat) : null;
};
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

const SUBSCRIBED = { token: "test-token" };
const DEVICE_DOT = [BASE.lon, BASE.lat];

describe("TripMap server-location subscription", () => {
  it("is skipped for a Traveler with a fix", () => {
    mount("traveler");
    deliver(DEVICE);

    expect(locationArgs()).toBe("skip");
    expect(dot()).toEqual(DEVICE_DOT);
  });

  it("runs for a Follower, whose dot is the server position", () => {
    mount("follower");

    expect(locationArgs()).toEqual(SUBSCRIBED);
    expect(dot()).toEqual([SERVER.lon, SERVER.lat]);
  });

  it("runs for a Traveler without a fix, who gets no dot from the server position", () => {
    mount("traveler");

    expect(locationArgs()).toEqual(SUBSCRIBED);
    expect(dot()).toBeNull();
  });

  it("runs again when the fix goes stale, and is skipped again on the next fix", () => {
    mount("traveler");
    deliver(DEVICE);

    advance(FRESH_MS - 1);
    expect(locationArgs()).toBe("skip");

    advance(1);
    expect(locationArgs()).toEqual(SUBSCRIBED);
    expect(dot()).toEqual(DEVICE_DOT);

    deliver(DEVICE);
    expect(locationArgs()).toBe("skip");
    expect(dot()).toEqual(DEVICE_DOT);
  });

  it("stays skipped while newer fixes keep arriving", () => {
    mount("traveler");
    deliver(DEVICE);
    advance(FRESH_MS - 1);
    deliver(movedNorth(100, 9));
    advance(FRESH_MS - 1);

    expect(locationArgs()).toBe("skip");
  });

  it("runs for a Traveler viewing another trip, despite a fix", () => {
    state.tripContextValue = viewingSummer();
    mount("traveler");
    deliver(DEVICE);

    expect(locationArgs()).toEqual(SUBSCRIBED);
    expect(dot()).toBeNull();
  });
});
