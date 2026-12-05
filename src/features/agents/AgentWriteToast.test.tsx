import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentSummary, AgentWriteAction } from "../../convex/tripcastApi";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { createFakeConvexClient, type FakeConvexClient } from "../../test/fakeConvexClient";
import { AgentWriteToasts } from "./AgentWriteToast";

vi.mock("convex/react", async () => (await import("../../test/fakeConvexClient")).fakeConvexReact);

const SUMMARY = "agentConnections:travelerGetAgentSummary";
const BASELINE = "agentActions:travelerGetAgentWriteBaseline";
const WRITES = "agentActions:travelerListNewAgentWrites";

let client: FakeConvexClient;
let connections: AgentSummary["connections"];
let disconnects: AgentSummary["disconnects"];
let rows: AgentWriteAction[];

const write = (seq: number, over: Partial<AgentWriteAction> = {}): AgentWriteAction => ({
  actionId: `action-${seq}`,
  credentialId: "agent-1",
  agentName: "Claude",
  agentLabel: null,
  createdAt: seq,
  seq,
  kind: "write",
  tool: "add_story",
  tripId: "trip-1",
  tripTitle: "Synthetic Trip",
  resultId: `result-${seq}`,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  connections = [{ credentialId: "agent-1", endsAt: null }];
  disconnects = [];
  rows = [];
  client = createFakeConvexClient((name, args) => {
    if (name === SUMMARY) {
      const since = (args.disconnectSeenAt as number | undefined) ?? 0;
      return { connections, disconnects: disconnects.filter((d) => d.createdAt > since) };
    }
    if (name === BASELINE) return 100;
    if (name === WRITES) return rows.filter((row) => row.seq > (args.afterSeq as number)).slice(0, 20);
    return undefined;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const publish = async () => {
  act(() => client.update());
  await flush();
};

async function mount() {
  const onOpen = vi.fn();
  const onShowAll = vi.fn();
  const view = render(
    <TripContextTestProvider value={{ viewingTripId: "trip-1" }}>
      <AgentWriteToasts token="test-token" onOpen={onOpen} onShowAll={onShowAll} />
    </TripContextTestProvider>,
  );
  await flush();
  return { ...view, onOpen, onShowAll };
}

const texts = () => screen.queryAllByRole("status").map((el) => el.textContent);
const listenArgs = () => client.log.filter((r) => r.name === WRITES).map((r) => r.args);

describe("agent write toasts", () => {
  it("shows each write type's text once and in order, for 8 seconds, and opens on tap", async () => {
    const { onOpen } = await mount();
    rows = [
      write(101),
      write(102, { tool: "create_mission", agentLabel: "laptop" }),
      write(103, { tool: "set_current_activity" }),
    ];
    await publish();
    await publish();
    expect(texts()).toEqual([
      "Claude added a storyTap to open",
      "Claude (laptop) created a missionTap to open",
      "Claude set your current activityTap to open",
    ]);

    fireEvent.click(screen.getByRole("button", { name: /added a story/ }));
    expect(onOpen).toHaveBeenCalledWith(rows[0]);
    expect(texts()).toHaveLength(2);

    await wait(7999);
    expect(texts()).toHaveLength(2);
    await wait(1);
    expect(texts()).toEqual([]);
    await publish();
    expect(texts()).toEqual([]);
  });

  it("names another trip", async () => {
    await mount();
    rows = [write(101, { tripId: "trip-2", tripTitle: "Other Trip" })];
    await publish();
    expect(texts()).toEqual(["Claude added a story to Other TripTap to open"]);
  });

  it("stacks 3, counts the rest, and shows them in turn", async () => {
    await mount();
    rows = [101, 102, 103, 104, 105].map((seq) => write(seq, { agentName: `Agent ${seq}` }));
    await publish();
    expect(texts()).toHaveLength(3);
    expect(screen.getByRole("button", { name: "+2 more" })).toBeInTheDocument();
    await wait(8000);
    expect(texts()).toEqual(["Agent 104 added a storyTap to open", "Agent 105 added a storyTap to open"]);
    expect(screen.queryByRole("button", { name: /more/ })).not.toBeInTheDocument();
  });

  it("opens the AI agents sheet from +N more", async () => {
    const { onShowAll } = await mount();
    rows = [101, 102, 103, 104].map((seq) => write(seq));
    await publish();
    fireEvent.click(screen.getByRole("button", { name: "+1 more" }));
    expect(onShowAll).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual([]);
  });

  it("starts from the baseline, asked once, and moves the cursor only when it holds 15 rows", async () => {
    await mount();
    rows = Array.from({ length: 14 }, (_, i) => write(101 + i));
    await publish();
    expect(listenArgs()).toEqual([{ token: "test-token", afterSeq: 100 }]);

    rows = [...rows, write(115)];
    await publish();
    expect(listenArgs()).toEqual([
      { token: "test-token", afterSeq: 100 },
      { token: "test-token", afterSeq: 115 },
    ]);
    expect(client.log.filter((r) => r.name === BASELINE)).toEqual([{ kind: "query", name: BASELINE, args: { token: "test-token" } }]);
    // All 15 were delivered once: 3 on screen, 12 counted.
    expect(screen.getByRole("button", { name: "+12 more" })).toBeInTheDocument();
  });

  it("does not listen with no agent connected, and stops when the last one goes", async () => {
    connections = [];
    await mount();
    expect(client.log.map((r) => r.name)).toEqual([SUMMARY]);

    connections = [{ credentialId: "agent-1", endsAt: null }];
    await publish();
    expect(client.active().map((s) => s.name)).toContain(WRITES);

    connections = [];
    await publish();
    expect(client.active().map((s) => s.name)).toEqual([SUMMARY]);
  });

  it("ignores ended connections and stops listening when the last live one ends", async () => {
    connections = [{ credentialId: "agent-old", endsAt: Date.now() - 1 }];
    await mount();
    expect(client.log.map((r) => r.name)).toEqual([SUMMARY]);

    connections = [{ credentialId: "agent-1", endsAt: Date.now() + 1000 }];
    await publish();
    expect(client.active().map((s) => s.name)).toContain(WRITES);

    // No server update: the connection simply reaches its end time.
    await wait(1100);
    expect(client.active().map((s) => s.name)).toEqual([SUMMARY]);
  });

  it("shows a disconnect once per device, across reloads", async () => {
    connections = [];
    disconnects = [{ credentialId: "agent-1", agentName: "Claude", agentLabel: null, createdAt: 500 }];
    const first = await mount();
    await publish();
    expect(texts()).toEqual(["Claude was disconnected: its sign-in was reused. Connect it again if this was you."]);
    await wait(8000);
    expect(texts()).toEqual([]);
    first.unmount();

    const second = await mount();
    expect(texts()).toEqual([]);
    second.unmount();

    disconnects = [...disconnects, { credentialId: "agent-2", agentName: "Claude", agentLabel: "phone", createdAt: 900 }];
    await mount();
    expect(texts()).toEqual(["Claude (phone) was disconnected: its sign-in was reused. Connect it again if this was you."]);
  });
});
