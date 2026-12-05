// What a followed agent write does on the map.

import React, { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { tripcastApi, type AgentWriteAction } from "../../convex/tripcastApi";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import TripMap from "../map/TripMap";
import { AUTUMN, SUMMER, SUMMER_PIN, SUMMER_STORY, TOKEN, following, installTripHooks, mocks, viewingSummer } from "../map/tripMapTestHarness";
import type { AgentOpenRequest } from "./followQueue";
import { isBusy, setFollowOwned } from "./useIsBusy";

vi.mock("convex/react", async () => (await import("../map/tripMapTestHarness")).tripConvexReact);
vi.mock("../../providers/BackgroundSaveProvider", () => ({
  useBackgroundSave: () => ({ saves: [], startSave: vi.fn(), retrySave: vi.fn(), dismissSave: vi.fn() }),
  BackgroundSaveProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../map/useTripPath", () => ({ useTripPath: vi.fn() }));
vi.mock("../map/usePendingTrail", () => ({ usePendingTrail: vi.fn() }));
vi.mock("../map/useLiveTrailPath", () => ({ useLiveTrailPath: vi.fn() }));
vi.mock("../map/useCloakingZones", () => ({ useCloakingZones: vi.fn() }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("../../native/locationWatcher", async () => (await import("../map/tripMapTestHarness")).tripLocationWatcherModule);
vi.mock("maplibre-gl", async () => (await import("../map/tripMapTestHarness")).tripMaplibreModule);
vi.mock("../map/AddCheckpointSheet", async () => (await import("../map/tripMapTestHarness")).tripCheckpointSheetModule);
vi.mock("../map/RouteVoteMapOverlay", async () => (await import("../map/tripMapTestHarness")).tripVoteOverlayModule);
vi.mock("../map/MissionMarkers", () => ({ default: () => null }));
vi.mock("../routevote/RouteVotePanel", async () => (await import("../map/tripMapTestHarness")).tripVotePanelModule);
vi.mock("../journal/JournalSheet", () => ({ default: () => null }));
vi.mock("../travelfunds/TravelFundsSheet", async () => (await import("../map/tripMapTestHarness")).tripFundsSheetModule);
vi.mock("../missions/MissionPanel", () => ({
  default: ({ open, pendingOpenDetailMissionId }: { open: boolean; pendingOpenDetailMissionId?: string | null }) =>
    open ? <div role="dialog" data-role="missions-sheet" data-testid="mission-panel">{pendingOpenDetailMissionId}</div> : null,
}));
vi.mock("../travelstate/TravelerStateSheet", () => ({ default: () => <div data-testid="state-sheet" /> }));

installTripHooks();
afterEach(() => {
  setFollowOwned(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The sheets focus the map once their height is known, which jsdom never reports on its own.
function measureSheets() {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly resized: () => void) {}
      observe() {
        this.resized();
      }
      unobserve() {}
      disconnect() {}
    },
  );
}

const claim = vi.fn(() => setFollowOwned(true));

function followed(tool: string, resultId: string, tripId = AUTUMN.tripId, isCurrent = () => true): AgentOpenRequest {
  const write: AgentWriteAction = {
    actionId: "action-1",
    credentialId: "agent-1",
    agentName: "Claude",
    agentLabel: null,
    createdAt: 1,
    seq: 1,
    kind: "write",
    tool,
    tripId,
    tripTitle: tripId === SUMMER.tripId ? SUMMER.title : AUTUMN.title,
    resultId,
  };
  return { ...write, follow: { isCurrent, claim } };
}

function Harness({ item }: { item: AgentOpenRequest }) {
  const [trip, setTrip] = useState(following());
  const [agentItem, setAgentItem] = useState<AgentOpenRequest | null>(item);
  return (
    <TripContextTestProvider value={{ ...trip, openPrivately: () => setTrip(viewingSummer()) }}>
      <button type="button" onClick={() => setTrip(viewingSummer())}>switch trip</button>
      <TripMap token={TOKEN} role="traveler" agentItem={agentItem} onAgentItemTaken={() => setAgentItem(null)} />
    </TripContextTestProvider>
  );
}

function answer(query: unknown, row: unknown) {
  mocks.query.mockImplementation(async (asked: unknown) => (asked === query ? row : null));
}

const STORY = {
  _id: "event-agent",
  type: "checkpoint",
  checkpointId: SUMMER_PIN._id,
  title: "Summer story",
  occurredAt: 1_000,
  createdAt: 1_000,
};
const MISSION = { _id: "mission-1", lat: 34.7, lon: 135.5 };
const ACTIVITY = { _id: "activity-1", title: "Ramen", startedAt: 1, lat: 35.6, lon: 139.7 };

const cameraCenters = () => [...mocks.easeTo.mock.calls].map(([options]) => (options as { center?: number[] }).center);
const statusCard = () => screen.getByRole("button", { name: /^Traveler status/ });

describe("a followed agent write", () => {
  it("opens the Story on another trip and focuses it; it is the Traveler's only once touched", async () => {
    measureSheets();
    answer(tripcastApi.journalEvents.getStoryEventByCheckpoint, STORY);
    render(<Harness item={followed("add_story", SUMMER_PIN._id, SUMMER.tripId)} />);
    expect(await screen.findByRole("heading", { name: "Summer story" })).toBeInTheDocument();
    await waitFor(() => expect(cameraCenters()).toContainEqual([SUMMER_STORY.lon, SUMMER_STORY.lat]));
    expect(claim).toHaveBeenCalled();
    expect(isBusy()).toBe(false);
    setFollowOwned(false);
    expect(isBusy()).toBe(true);
  });

  it.each([
    ["this trip", AUTUMN.tripId],
    ["another trip", SUMMER.tripId],
  ])("opens the Mission detail on %s and focuses it", async (_, tripId) => {
    measureSheets();
    answer(tripcastApi.missions.getMission, MISSION);
    render(<Harness item={followed("create_mission", "mission-1", tripId)} />);
    expect(await screen.findByTestId("mission-panel")).toHaveTextContent("mission-1");
    await waitFor(() => expect(cameraCenters()).toContainEqual([MISSION.lon, MISSION.lat]));
    expect(isBusy()).toBe(false);
  });

  it("highlights and focuses the current-activity card, opening nothing until tapped", async () => {
    answer(tripcastApi.currentActivity.travelerGetCurrentActivity, ACTIVITY);
    render(<Harness item={followed("set_current_activity", "activity-1")} />);
    await waitFor(() => expect(statusCard().closest(".ring-4")).not.toBeNull());
    expect(cameraCenters()).toContainEqual([ACTIVITY.lon, ACTIVITY.lat]);
    expect(screen.queryByTestId("state-sheet")).not.toBeInTheDocument();
    fireEvent.click(statusCard());
    expect(await screen.findByTestId("state-sheet")).toBeInTheDocument();
    expect(statusCard().closest(".ring-4")).toBeNull();
    expect(isBusy()).toBe(true);
  });

  it("keeps the item's focus over the camera fit of the trip it switched to", async () => {
    answer(tripcastApi.currentActivity.travelerGetCurrentActivity, ACTIVITY);
    render(<Harness item={followed("set_current_activity", "activity-1", SUMMER.tripId)} />);
    await waitFor(() => expect(cameraCenters()).toContainEqual([ACTIVITY.lon, ACTIVITY.lat]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The fit of the new trip's one pin would be a jump to it.
    const jumps = mocks.jumpTo.mock.calls.map(([options]) => (options as { center?: number[] }).center);
    expect(jumps).not.toContainEqual([SUMMER_PIN.lon, SUMMER_PIN.lat]);
    expect(mocks.fitBounds).not.toHaveBeenCalled();
  });

  it("opens nothing if the Traveler touched something during the lookup", async () => {
    answer(tripcastApi.missions.getMission, { _id: "mission-1" });
    render(<Harness item={followed("create_mission", "mission-1", AUTUMN.tripId, () => false)} />);
    await waitFor(() => expect(mocks.query).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("mission-panel")).not.toBeInTheDocument();
  });

  it("stays quiet about an item that is gone", async () => {
    answer(tripcastApi.missions.getMission, null);
    render(<Harness item={followed("create_mission", "gone")} />);
    await waitFor(() => expect(mocks.query).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("That item no longer exists.")).not.toBeInTheDocument();
  });

  it("is busy as Replay while an applied custom window loads", async () => {
    let finish!: (manifest: unknown) => void;
    mocks.query.mockImplementation(async (asked: unknown) =>
      asked === tripcastApi.replayRoutes.manifest ? new Promise((resolve) => (finish = resolve)) : null,
    );
    render(<Harness item={followed("create_mission", "gone", AUTUMN.tripId, () => false)} />);
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    fireEvent.click(await screen.findByRole("button", { name: /Custom date range/ }));
    fireEvent.change(await screen.findByLabelText("Start"), { target: { value: "2026-06-02T09:00" } });
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "2026-06-03T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(isBusy()).toBe(true);
    // Another trip's view by the time the manifest answers: the load ends with no replay.
    fireEvent.click(screen.getByRole("button", { name: "switch trip" }));
    await act(async () => finish({}));
    await waitFor(() => expect(isBusy()).toBe(false));
  });

  it("reports a Traveler sheet as busy", async () => {
    answer(tripcastApi.missions.getMission, null);
    render(<Harness item={followed("create_mission", "gone")} />);
    expect(isBusy()).toBe(false);
    fireEvent.click(statusCard());
    expect(isBusy()).toBe(true);
  });
});
