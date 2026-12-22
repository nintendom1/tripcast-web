// Launch-time GPS Follow Mode (web #282). Every coordinate here is synthetic.

import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  mocks,
  tripMapInstances,
  pinsByTrip,
  AUTUMN,
  SUMMER,
  pin,
  following,
  viewingSummer,
  renderMap,
  startTripReplay,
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

const PIN = pin("pin-grid", 0.5, 0.5);
const PIN_CENTER = [0.5, 0.5];
const FIX_CENTER = [0.7, 0.6];

let watchers: Array<(position: unknown) => void> = [];

/** The GPS stays silent until `deliverFix`. */
beforeEach(() => {
  watchers = [];
  pinsByTrip[AUTUMN.tripId] = [PIN];
  pinsByTrip[SUMMER.tripId] = [pin("pin-grid-other", 0.2, 0.2)];
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      watchPosition: vi.fn((onSuccess: (position: unknown) => void) => {
        watchers.push(onSuccess);
        return watchers.length;
      }),
      clearWatch: vi.fn(),
      getCurrentPosition: vi.fn(),
    },
  });
});

async function deliverFix(lat = 0.6, lon = 0.7) {
  await waitFor(() => expect(watchers.length).toBeGreaterThan(0));
  act(() => {
    watchers.at(-1)!({ coords: { latitude: lat, longitude: lon, accuracy: 9 }, timestamp: Date.now() });
  });
}

const centerButton = () => screen.getByRole("button", { name: "Center map on traveler" });
const expectFollowing = () => expect(centerButton()).toHaveClass("text-[var(--flag)]");
const expectNotFollowing = () => expect(centerButton()).not.toHaveClass("text-[var(--flag)]");
const centersOf = (mock: typeof mocks.jumpTo) =>
  mock.mock.calls.map(([options]) => (options as { center?: number[] }).center).filter(Boolean);
const expectFollowedFix = async () => {
  await waitFor(() => {
    expectFollowing();
    expect(centersOf(mocks.easeTo)).toContainEqual(FIX_CENTER);
  });
};
const expectCameraIgnoredFix = () => {
  expectNotFollowing();
  expect(centersOf(mocks.jumpTo)).not.toContainEqual(FIX_CENTER);
  expect(centersOf(mocks.easeTo)).not.toContainEqual(FIX_CENTER);
};
const expectPinCentered = () => waitFor(() => expect(centersOf(mocks.jumpTo)).toContainEqual(PIN_CENTER));

function pan() {
  act(() => {
    tripMapInstances.at(-1)!.handlers.dragstart!({});
  });
}
function userZoom() {
  act(() => {
    tripMapInstances.at(-1)!.handlers.zoomstart!({ originalEvent: new WheelEvent("wheel") });
  });
}

describe("TripMap GPS Follow Mode at launch", () => {
  it("GPS first: follows the fix, and later checkpoints do not take the camera", async () => {
    pinsByTrip[AUTUMN.tripId] = undefined;
    const map = renderMap(following());
    await deliverFix();
    await expectFollowedFix();

    pinsByTrip[AUTUMN.tripId] = [PIN];
    map.view(following());

    expectFollowing();
    expect(centersOf(mocks.jumpTo)).not.toContainEqual(PIN_CENTER);
  });

  it("checkpoints first: centers the latest pin, then follows the first fix", async () => {
    renderMap(following());
    await expectPinCentered();
    expectNotFollowing();

    await deliverFix();

    await expectFollowedFix();
  });

  it("map load last: follows a fix and pins that were both there before the map finished loading", async () => {
    vi.mocked(navigator.geolocation.watchPosition).mockImplementation((onSuccess) => {
      onSuccess({ coords: { latitude: 0.6, longitude: 0.7, accuracy: 9 }, timestamp: Date.now() } as GeolocationPosition);
      return 1;
    });
    renderMap(following());
    act(() => {
      tripMapInstances.at(-1)!.handlers.load?.({});
    });

    await expectFollowedFix();
    expect(centersOf(mocks.jumpTo)).not.toContainEqual(PIN_CENTER);
  });

  it("GPS temporarily unavailable: follows the fix that arrives after an error", async () => {
    const errors: Array<(error: unknown) => void> = [];
    vi.mocked(navigator.geolocation.getCurrentPosition).mockImplementation((_ok, onError) => {
      errors.push(onError as (error: unknown) => void);
    });
    renderMap(following());
    await expectPinCentered();
    act(() => errors.forEach((fail) => fail({ code: 2 })));
    expectNotFollowing();

    await deliverFix();

    await expectFollowedFix();
  });

  it.each([["pan", pan], ["zoom", userZoom]])("a user %s after the pin fallback keeps follow off", async (_name, gesture) => {
    renderMap(following());
    await expectPinCentered();
    gesture();

    await deliverFix();

    expectCameraIgnoredFix();
  });

  it.each([["pan", pan], ["zoom", userZoom]])("a user %s with nothing to center keeps the camera", async (_name, gesture) => {
    pinsByTrip[AUTUMN.tripId] = [];
    renderMap(following());
    await waitFor(() => expect(tripMapInstances.length).toBeGreaterThan(0));
    gesture();

    await deliverFix();

    expectCameraIgnoredFix();
  });

  it("a programmatic zoom before the fix does not cancel following", async () => {
    renderMap(following());
    await expectPinCentered();
    act(() => {
      tripMapInstances.at(-1)!.handlers.zoomstart!({});
    });

    await deliverFix();

    await expectFollowedFix();
  });

  it("follows only once: a pan after launch stays unfollowed until manual recenter", async () => {
    pinsByTrip[AUTUMN.tripId] = undefined;
    renderMap(following());
    await deliverFix();
    await expectFollowedFix();
    pan();

    await deliverFix(0.61, 0.71);
    expectNotFollowing();

    fireEvent.click(centerButton());
    await waitFor(expectFollowing);
  });

  it("Replay started before the fix keeps follow off", async () => {
    renderMap(following());
    await expectPinCentered();
    await startTripReplay();

    await deliverFix();

    expectCameraIgnoredFix();
  });

  it("Replay turns an active follow off, and closing it does not turn follow back on", async () => {
    renderMap(following());
    await deliverFix();
    await expectFollowedFix();

    const hud = await startTripReplay();
    expectNotFollowing();
    fireEvent.click(screen.getByRole("button", { name: "Close trip replay" }));
    await waitFor(() => expect(hud).not.toBeInTheDocument());
    mocks.easeTo.mockClear();
    await deliverFix(0.61, 0.71);

    expectNotFollowing();
    expect(centersOf(mocks.easeTo)).toEqual([]);
  });

  it("a private trip view at launch is not followed, also after returning to the current trip", async () => {
    const map = renderMap(viewingSummer());
    await deliverFix();
    expectCameraIgnoredFix();

    map.view(following());
    await deliverFix(0.6, 0.7);

    expectCameraIgnoredFix();
  });

  it("a trip view change before the fix keeps follow off", async () => {
    const map = renderMap(following());
    await expectPinCentered();
    map.view(viewingSummer());
    map.view(following());

    await deliverFix();

    expectCameraIgnoredFix();
  });
});
