// What a tapped agent write does on the map.

import React, { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { tripcastApi, type AgentWriteAction } from "../../convex/tripcastApi";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import TripMap from "../map/TripMap";
import { AUTUMN, SUMMER, SUMMER_PIN, TOKEN, following, installTripHooks, mocks, viewingSummer } from "../map/tripMapTestHarness";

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
    open ? <div data-testid="mission-panel">{pendingOpenDetailMissionId}</div> : null,
}));
vi.mock("../travelstate/TravelerStateSheet", () => ({ default: () => <div data-testid="state-sheet" /> }));

installTripHooks();

const openPrivately = vi.fn();

function write(tool: string, resultId: string, tripId: string): AgentWriteAction {
  return {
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
}

function Harness({ item }: { item: AgentWriteAction }) {
  const [trip, setTrip] = useState(following());
  const [agentItem, setAgentItem] = useState<AgentWriteAction | null>(item);
  return (
    <TripContextTestProvider
      value={{
        ...trip,
        openPrivately: (target) => {
          openPrivately(target);
          setTrip(viewingSummer());
        },
      }}
    >
      <TripMap token={TOKEN} role="traveler" agentItem={agentItem} onAgentItemTaken={() => setAgentItem(null)} />
    </TripContextTestProvider>
  );
}

function answer(rows: Map<unknown, unknown>) {
  mocks.query.mockImplementation(async (query: unknown) => rows.get(query) ?? null);
}

const SUMMER_EVENT = {
  _id: "event-agent",
  type: "checkpoint",
  checkpointId: SUMMER_PIN._id,
  title: "Summer story",
  occurredAt: 1_000,
  createdAt: 1_000,
};

describe("opening an agent write", () => {
  it("switches the view on this device for another trip, then opens the story", async () => {
    answer(new Map([[tripcastApi.journalEvents.getStoryEventByCheckpoint, SUMMER_EVENT]]));
    render(<Harness item={write("add_story", SUMMER_PIN._id, SUMMER.tripId)} />);
    expect(await screen.findByRole("heading", { name: "Summer story" })).toBeInTheDocument();
    expect(openPrivately).toHaveBeenCalledWith({ tripId: SUMMER.tripId, title: SUMMER.title });
  });

  it("opens the Mission detail", async () => {
    answer(new Map([[tripcastApi.missions.getMission, { _id: "mission-1" }]]));
    render(<Harness item={write("create_mission", "mission-1", AUTUMN.tripId)} />);
    expect(await screen.findByTestId("mission-panel")).toHaveTextContent("mission-1");
    expect(openPrivately).not.toHaveBeenCalled();
  });

  it("opens the current-activity card", async () => {
    answer(new Map([[tripcastApi.currentActivity.travelerGetCurrentActivity, { _id: "activity-1" }]]));
    render(<Harness item={write("set_current_activity", "activity-1", AUTUMN.tripId)} />);
    expect(await screen.findByTestId("state-sheet")).toBeInTheDocument();
  });

  it.each([
    ["add_story", "gone"],
    ["create_mission", "gone"],
    ["set_current_activity", "replaced"],
  ])("says a missing %s item no longer exists, without switching trips", async (tool, resultId) => {
    answer(new Map([[tripcastApi.currentActivity.travelerGetCurrentActivity, { _id: "newer" }]]));
    render(<Harness item={write(tool, resultId, SUMMER.tripId)} />);
    await waitFor(() => expect(screen.getByText("That item no longer exists.")).toBeInTheDocument());
    expect(openPrivately).not.toHaveBeenCalled();
    expect(screen.queryByTestId("state-sheet")).not.toBeInTheDocument();
  });
});
