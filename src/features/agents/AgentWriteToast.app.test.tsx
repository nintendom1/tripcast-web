// Where the app mounts the agent listener, and where a tap goes.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import type { AgentWriteAction } from "../../convex/tripcastApi";
import { getStoredSession } from "../../lib/auth";
import { createFakeConvexClient, type FakeConvexClient } from "../../test/fakeConvexClient";

vi.mock("convex/react", async () => (await import("../../test/fakeConvexClient")).fakeConvexReact);
vi.mock("../../lib/auth", () => ({ getStoredSession: vi.fn(), clearStoredSession: vi.fn(), setStoredSession: vi.fn() }));
vi.mock("../map/TripMap", () => ({
  default: ({ agentItem }: { agentItem?: AgentWriteAction | null }) => <div data-testid="trip-map">{agentItem?.resultId}</div>,
}));

let client: FakeConvexClient;
let rows: AgentWriteAction[];

function start(role: "traveler" | "follower") {
  vi.mocked(getStoredSession).mockReturnValue(
    role === "traveler"
      ? { token: "test-token", role, sessionType: "legacy" }
      : { token: "follower-token", role, sessionType: "follower", username: "f1", displayName: "Follower" },
  );
  client = createFakeConvexClient((name) => {
    if (name === "auth:currentSession" || name === "followers:followerCurrentSession") return { role };
    if (name === "agentConnections:travelerGetAgentSummary") {
      return { connections: [{ credentialId: "agent-1", endsAt: null }], disconnects: [] };
    }
    if (name === "agentActions:travelerGetAgentWriteBaseline") return 0;
    if (name === "agentActions:travelerListNewAgentWrites") return rows;
    return undefined;
  });
  render(<App convexReady />);
}

beforeEach(() => {
  localStorage.clear();
  rows = [];
});

describe("App: agent notices", () => {
  it("hands a tapped write to the map", async () => {
    start("traveler");
    expect(await screen.findByTestId("trip-map")).toBeEmptyDOMElement();
    rows = [{
      actionId: "action-1",
      credentialId: "agent-1",
      agentName: "Claude",
      agentLabel: null,
      createdAt: 1,
      seq: 1,
      kind: "write",
      tool: "add_story",
      tripId: null,
      tripTitle: null,
      resultId: "result-1",
    }];
    await act(async () => client.update());
    fireEvent.click(await screen.findByRole("button", { name: /Claude added a story/ }));
    expect(screen.getByTestId("trip-map")).toHaveTextContent("result-1");
  });

  it("never listens for a Follower", async () => {
    start("follower");
    await screen.findByTestId("trip-map");
    expect(client.log.filter((r) => r.name.startsWith("agent"))).toEqual([]);
  });
});
