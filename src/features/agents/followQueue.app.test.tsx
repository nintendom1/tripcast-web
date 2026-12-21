// Follow AI Edits as the app wires it: what reaches the map, and when.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import type { AgentWriteAction } from "../../convex/tripcastApi";
import { getStoredSession } from "../../lib/auth";
import { createFakeConvexClient, type FakeConvexClient } from "../../test/fakeConvexClient";
import { setFollowEdits, setFollowOverStory, setSwitchTrips } from "./followEditsSetting";
import type { AgentOpenRequest } from "./followQueue";

const received: AgentOpenRequest[] = [];

vi.mock("../../providers/TripContextProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../providers/TripContextProvider")>();
  return {
    ...actual,
    // The agent notices and the follower see a viewed trip; the write helper below leaves trips untagged by default.
    useOptionalTripContext: () => ({ ...actual.useOptionalTripContext(), viewingTripId: "trip-viewed" }),
  };
});
vi.mock("convex/react", async () => (await import("../../test/fakeConvexClient")).fakeConvexReact);
vi.mock("../../lib/auth", () => ({ getStoredSession: vi.fn(), clearStoredSession: vi.fn(), setStoredSession: vi.fn() }));
vi.mock("../map/TripMap", () => ({
  default: ({ agentItem }: { agentItem?: AgentOpenRequest | null }) => {
    if (agentItem && received.at(-1) !== agentItem) received.push(agentItem);
    return <div data-testid="trip-map" />;
  },
}));
vi.mock("../options/OptionsSheet", () => ({ default: () => null, OptionsSheet: () => null }));

let client: FakeConvexClient;
let rows: AgentWriteAction[];
let disconnects: { credentialId: string; agentName: string; agentLabel: string | null; createdAt: number }[];

const write = (seq: number): AgentWriteAction => ({
  actionId: `action-${seq}`,
  credentialId: "agent-1",
  agentName: "Claude",
  agentLabel: null,
  createdAt: seq,
  seq,
  kind: "write",
  tool: "add_story",
  tripId: null,
  tripTitle: null,
  resultId: `result-${seq}`,
});

async function start() {
  render(<App convexReady />);
  await screen.findByTestId("trip-map");
  await act(async () => {});
}

async function deliver(...writes: AgentWriteAction[]) {
  rows = writes;
  await act(async () => client.update());
}

const openedIds = () => received.map((item) => item.resultId);

beforeEach(() => {
  localStorage.clear();
  received.length = 0;
  rows = [];
  disconnects = [];
  vi.mocked(getStoredSession).mockReturnValue({ token: "test-token", role: "traveler", sessionType: "legacy" });
  client = createFakeConvexClient((name, args) => {
    if (name === "auth:currentSession") return { role: "traveler" };
    if (name === "agentConnections:travelerGetAgentSummary") {
      const since = (args.disconnectSeenAt as number | undefined) ?? 0;
      return { connections: [{ credentialId: "agent-1", endsAt: null }], disconnects: disconnects.filter((d) => d.createdAt > since) };
    }
    if (name === "agentActions:travelerGetAgentWriteBaseline") return 0;
    if (name === "agentActions:travelerListNewAgentWrites") return rows;
    return undefined;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("App: Follow AI Edits", () => {
  it("opens nothing while off, and still shows the toast", async () => {
    await start();
    await deliver(write(1));
    expect(await screen.findByRole("button", { name: /Claude added a story/ })).toBeInTheDocument();
    expect(openedIds()).toEqual([]);
  });

  it("hands writes to the map in order, 5 seconds apart", async () => {
    setFollowEdits(true);
    await start();
    vi.useFakeTimers();
    await deliver(write(1), write(2));
    expect(openedIds()).toEqual(["result-1"]);
    expect(received[0].follow?.isCurrent()).toBe(true);
    await act(async () => vi.advanceTimersByTime(4999));
    expect(openedIds()).toEqual(["result-1"]);
    await act(async () => vi.advanceTimersByTime(1));
    expect(openedIds()).toEqual(["result-1", "result-2"]);
  });

  it.each([
    [false, ["result-2"]],
    [true, ["result-1"]],
  ])("with Also switch trips %s, handles a write on another trip", async (switchTrips, expected) => {
    setFollowEdits(true);
    setSwitchTrips(switchTrips);
    await start();
    await deliver({ ...write(1), tripId: "trip-other" }, { ...write(2), tripId: "trip-viewed" });
    expect(openedIds()).toEqual(expected);
  });

  it("stops at a tap", async () => {
    setFollowEdits(true);
    await start();
    vi.useFakeTimers();
    await deliver(write(1), write(2));
    fireEvent.pointerDown(document.body);
    await act(async () => vi.advanceTimersByTime(20_000));
    expect(openedIds()).toEqual(["result-1"]);
  });

  it("shows a toast and opens nothing while Options is open", async () => {
    setFollowEdits(true);
    await start();
    fireEvent.click(screen.getByRole("button", { name: /options|menu|settings/i }));
    await deliver(write(1));
    expect(await screen.findByRole("button", { name: /Claude added a story/ })).toBeInTheDocument();
    expect(openedIds()).toEqual([]);
  });
});

describe("App: story tools and navigation", () => {
  const fresh = (seq: number, tool: string, over: Partial<AgentWriteAction> = {}): AgentWriteAction => ({
    ...write(seq),
    createdAt: Date.now(),
    tool,
    ...over,
  });
  const subscriptions = (name: string) => client.active().filter((s) => s.name === name);
  const SUMMARY = "agentConnections:travelerGetAgentSummary";
  const WRITES = "agentActions:travelerListNewAgentWrites";

  it.each([
    ["off from the start", false],
    ["on from the start", true],
  ])("holds one listener for agent writes and one summary with Follow AI Edits %s, and after a disconnect notice", async (_, followOn) => {
    setFollowEdits(followOn);
    disconnects = [{ credentialId: "agent-1", agentName: "Claude", agentLabel: null, createdAt: 500 }];
    await start();
    expect(await screen.findByText(/was disconnected/)).toBeInTheDocument();
    expect(subscriptions(SUMMARY)).toHaveLength(1);
    expect(subscriptions(SUMMARY)[0].args).toEqual({ token: "test-token", disconnectSeenAt: 500 });
    expect(subscriptions(WRITES)).toHaveLength(1);
  });

  it("holds one listener when Follow AI Edits is turned on mid-session", async () => {
    await start();
    await act(async () => setFollowEdits(true));
    await deliver(write(1));
    expect(subscriptions(SUMMARY)).toHaveLength(1);
    expect(subscriptions(WRITES)).toHaveLength(1);
    expect(openedIds()).toEqual(["result-1"]);
  });

  it.each(["focus_story", "focus_map"])("drops %s while Follow AI Edits is off: no toast, nothing opened", async (tool) => {
    await start();
    await deliver(fresh(1, tool));
    await act(async () => {});
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(openedIds()).toEqual([]);
  });

  it.each(["focus_story", "focus_map"])("hands %s to the map, with a toast, while Follow AI Edits is on", async (tool) => {
    setFollowEdits(true);
    await start();
    await deliver(fresh(1, tool));
    expect(openedIds()).toEqual(["result-1"]);
    expect(received[0].tool).toBe(tool);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("drops a stale navigation write, so a reconnect never replays it", async () => {
    setFollowEdits(true);
    await start();
    await deliver(fresh(1, "focus_map", { createdAt: Date.now() - 120_000 }), fresh(2, "update_story", { createdAt: Date.now() - 120_000 }));
    expect(openedIds()).toEqual(["result-2"]);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("updated a story");
  });

  it("opens an edited Story, and shows a deleted one with nothing to open", async () => {
    setFollowEdits(true);
    await start();
    vi.useFakeTimers();
    await deliver(fresh(1, "delete_story"), fresh(2, "update_story"));
    // Delete: a toast that is no button, and nothing for the map; the edit follows at once.
    expect(screen.getByText("Claude deleted a story")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /deleted a story/ })).not.toBeInTheDocument();
    expect(openedIds()).toEqual(["result-2"]);
  });

  it("lets a change replace a Story being read only if the Traveler allowed it (the queue's rule, as wired)", async () => {
    setFollowEdits(true);
    setFollowOverStory(true);
    await start();
    await deliver(write(1));
    expect(openedIds()).toEqual(["result-1"]);
  });
});
