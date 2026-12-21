// What a followed agent write does on the map.

import React, { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tripcastApi, type AgentWriteAction } from "../../convex/tripcastApi";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import TripMap from "../map/TripMap";
import { AUTUMN, AUTUMN_STORY, SUMMER, SUMMER_PIN, SUMMER_STORY, TOKEN, following, installTripHooks, journalByTrip, mocks, story, viewingSummer } from "../map/tripMapTestHarness";
import type { AgentOpenRequest } from "./followQueue";
import { setFollowEdits, setFollowOverStory } from "./followEditsSetting";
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

describe("story tools on the map", () => {
  afterEach(() => localStorage.clear());

  // Two Stories of the viewed trip, in the journal the sheet reads them from.
  const FIRST = story("story-1", "cp-1", "First story");
  const SECOND = story("story-2", "cp-2", "Second story");
  beforeEach(() => {
    journalByTrip[AUTUMN.tripId] = [AUTUMN_STORY, FIRST, SECOND];
  });

  function answerStories() {
    mocks.query.mockImplementation(async (asked: unknown, args: unknown) => {
      if (asked !== tripcastApi.journalEvents.getStoryEventByCheckpoint) return null;
      return [FIRST, SECOND].find((row) => row.checkpointId === (args as { checkpointId: string }).checkpointId) ?? null;
    });
  }

  // What the Traveler tapped (no follow ticket), then what an agent sends one after another.
  const tapped = (tool: string, resultId: string): AgentOpenRequest => {
    const { follow: _follow, ...write } = followed(tool, resultId);
    return write;
  };
  // Items are sent from the test, not by a button: a click outside the Story's sheet would close it first.
  let send: (item: AgentOpenRequest) => void = () => {};
  function Sequence() {
    const [agentItem, setAgentItem] = useState<AgentOpenRequest | null>(null);
    send = (item) => setAgentItem({ ...item });
    return (
      <TripContextTestProvider value={following()}>
        <TripMap token={TOKEN} role="traveler" agentItem={agentItem} onAgentItemTaken={() => setAgentItem(null)} />
      </TripContextTestProvider>
    );
  }
  const sendItem = (item: AgentOpenRequest) => act(async () => send(item));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

  it.each(["update_story", "focus_story"])("opens the Story of %s on another trip and focuses it, as for a new Story", async (tool) => {
    measureSheets();
    answer(tripcastApi.journalEvents.getStoryEventByCheckpoint, STORY);
    render(<Harness item={followed(tool, SUMMER_PIN._id, SUMMER.tripId)} />);
    expect(await screen.findByRole("heading", { name: "Summer story" })).toBeInTheDocument();
    await waitFor(() => expect(cameraCenters()).toContainEqual([SUMMER_STORY.lon, SUMMER_STORY.lat]));
    expect(claim).toHaveBeenCalled();
  });

  it("opens nothing for a deleted Story, and does not even look it up", async () => {
    answerStories();
    render(<Harness item={followed("delete_story", "cp-1")} />);
    await settle();
    expect(screen.queryByRole("heading", { name: "First story" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.query).not.toHaveBeenCalledWith(tripcastApi.journalEvents.getStoryEventByCheckpoint, expect.anything());
  });

  // The Traveler is reading the first Story: the sheet is up, and counts as busy for anything but navigation.
  async function readFirstStory() {
    await sendItem(tapped("add_story", "cp-1"));
    expect(await screen.findByRole("heading", { name: "First story" })).toBeInTheDocument();
    expect(isBusy()).toBe(true);
    expect(isBusy({ ignoreStory: true })).toBe(false);
  }

  it("replaces a Story being read when an agent asks to show another one", async () => {
    answerStories();
    render(<Sequence />);
    await readFirstStory();
    await sendItem(followed("focus_story", "cp-2"));
    expect(await screen.findByRole("heading", { name: "Second story" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "First story" })).not.toBeInTheDocument();
  });

  it.each([
    ["off", false, "First story"],
    ["on", true, "Second story"],
  ])("with Allow AI navigation while viewing a story %s, a new Story keeps or replaces the Story being read: %s", async (_, allowed, heading) => {
    setFollowEdits(true);
    setFollowOverStory(allowed);
    answerStories();
    render(<Sequence />);
    await readFirstStory();
    await sendItem(followed("add_story", "cp-2"));
    await waitFor(() => expect(mocks.query).toHaveBeenCalledTimes(2));
    await settle();
    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.queryAllByRole("heading", { name: /^(First|Second) story$/ })).toHaveLength(1);
  });

  it("never replaces a Story that is being edited, even when navigation or the setting allows it", async () => {
    setFollowEdits(true);
    setFollowOverStory(true);
    answerStories();
    render(<Sequence />);
    await sendItem(tapped("add_story", "cp-1"));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByText(/^Edit (Story|Check In)$/)).toBeInTheDocument();
    expect(isBusy({ ignoreStory: true })).toBe(true);
    for (const tool of ["focus_story", "add_story", "update_story"]) {
      await sendItem(followed(tool, "cp-2"));
      await settle();
    }
    expect(mocks.query).toHaveBeenCalledWith(tripcastApi.journalEvents.getStoryEventByCheckpoint, expect.objectContaining({ checkpointId: "cp-2" }));
    expect(screen.getByText(/^Edit (Story|Check In)$/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Second story" })).not.toBeInTheDocument();
  });

  it("moves the map for focus_map, closing the Story being read, and keeps the zoom when none is sent", async () => {
    answerStories();
    render(<Sequence />);
    await readFirstStory();
    claim.mockClear();
    await sendItem({ ...followed("focus_map", "map"), target: { lat: 10, lon: 20, zoom: 9 } });
    await waitFor(() => expect(cameraCenters()).toContainEqual([20, 10]));
    expect(mocks.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [20, 10], zoom: 9 }));
    expect(screen.queryByRole("heading", { name: "First story" })).not.toBeInTheDocument();
    // Nothing was opened, so nothing became the Traveler's to protect.
    expect(claim).not.toHaveBeenCalled();
    expect(isBusy()).toBe(false);

    await sendItem({ ...followed("focus_map", "map"), target: { lat: 30, lon: 40 } });
    await waitFor(() => expect(cameraCenters()).toContainEqual([40, 30]));
    expect(mocks.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [40, 30], zoom: 12 }));
  });

  it("does not move the map for focus_map over a sheet or form of the Traveler", async () => {
    render(<Sequence />);
    fireEvent.click(statusCard());
    expect(await screen.findByTestId("state-sheet")).toBeInTheDocument();
    await sendItem({ ...followed("focus_map", "map"), target: { lat: 10, lon: 20, zoom: 9 } });
    await settle();
    expect(cameraCenters()).not.toContainEqual([20, 10]);
    expect(screen.getByTestId("state-sheet")).toBeInTheDocument();
  });
});
