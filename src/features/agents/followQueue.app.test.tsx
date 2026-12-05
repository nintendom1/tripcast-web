// Follow AI Edits as the app wires it: what reaches the map, and when.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import type { AgentWriteAction } from "../../convex/tripcastApi";
import { getStoredSession } from "../../lib/auth";
import { createFakeConvexClient, type FakeConvexClient } from "../../test/fakeConvexClient";
import { setFollowEdits, setSwitchTrips } from "./followEditsSetting";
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
  vi.mocked(getStoredSession).mockReturnValue({ token: "test-token", role: "traveler", sessionType: "legacy" });
  client = createFakeConvexClient((name) => {
    if (name === "auth:currentSession") return { role: "traveler" };
    if (name === "agentConnections:travelerGetAgentSummary") {
      return { connections: [{ credentialId: "agent-1", endsAt: null }], disconnects: [] };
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
