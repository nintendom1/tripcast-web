import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentSummary, AgentWriteAction } from "../../convex/tripcastApi";
import { TripContextTestProvider } from "../../providers/TripContextProvider";
import { createFakeConvexClient, type FakeConvexClient } from "../../test/fakeConvexClient";
import { AgentWriteToasts } from "./AgentWriteToast";
import { setFollowEdits } from "./followEditsSetting";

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
  const onFollow = vi.fn();
  const view = render(
    <TripContextTestProvider value={{ viewingTripId: "trip-1" }}>
      <AgentWriteToasts token="test-token" onOpen={onOpen} onShowAll={onShowAll} onFollow={onFollow} />
    </TripContextTestProvider>,
  );
  await flush();
  return { ...view, onOpen, onShowAll, onFollow };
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

describe("agent write toasts: story tools and navigation", () => {
  const fresh = (seq: number, over: Partial<AgentWriteAction> = {}) => write(seq, { createdAt: Date.now(), ...over });

  it("says what each new tool did, and opens the Story of an edit", async () => {
    const { onOpen } = await mount();
    setFollowEdits(true);
    rows = [
      fresh(101, { tool: "update_story" }),
      fresh(102, { tool: "focus_story" }),
      fresh(103, { tool: "focus_map", resultId: "map", target: { lat: 1, lon: 2 } }),
    ];
    await publish();
    expect(texts()).toEqual([
      "Claude updated a storyTap to open",
      "Claude showed a storyTap to open",
      "Claude showed a place on the mapTap to open",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /updated a story/ }));
    expect(onOpen).toHaveBeenCalledWith(rows[0]);
  });

  it("shows a delete with nothing to tap or open", async () => {
    const { onOpen } = await mount();
    rows = [write(101, { tool: "delete_story", tripId: "trip-2", tripTitle: "Other Trip" })];
    await publish();
    expect(texts()).toEqual(["Claude deleted a story from Other Trip"]);
    expect(screen.queryByRole("button", { name: /deleted a story/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Tap to open")).not.toBeInTheDocument();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it.each(["focus_story", "focus_map"])("drops %s with no toast while Follow AI Edits is off, and shows the rest", async (tool) => {
    const { onFollow } = await mount();
    rows = [fresh(101, { tool }), fresh(102, { tool: "update_story" })];
    await publish();
    expect(texts()).toEqual(["Claude updated a storyTap to open"]);
    expect(onFollow).toHaveBeenCalledTimes(0);
  });

  it("turning Follow AI Edits on mid-session hands writes on, from the same single listener", async () => {
    const { onFollow } = await mount();
    rows = [fresh(101)];
    await publish();
    expect(onFollow).not.toHaveBeenCalled();

    setFollowEdits(true);
    rows = [...rows, fresh(102, { tool: "focus_story" })];
    await publish();
    expect(onFollow).toHaveBeenCalledTimes(1);
    expect(onFollow).toHaveBeenCalledWith([rows[1]]);
    expect(texts()).toContain("Claude showed a storyTap to open");
    expect(client.active().filter((s) => s.name === WRITES)).toHaveLength(1);
  });

  it("drops a navigation write older than 60 seconds, but not an old edit", async () => {
    setFollowEdits(true);
    const { onFollow } = await mount();
    rows = [
      fresh(101, { tool: "focus_map", createdAt: Date.now() - 61_000 }),
      fresh(102, { tool: "focus_story", createdAt: Date.now() - 59_000 }),
      fresh(103, { tool: "update_story", createdAt: Date.now() - 3_600_000 }),
    ];
    await publish();
    expect(texts()).toEqual(["Claude showed a storyTap to open", "Claude updated a storyTap to open"]);
    expect(onFollow).toHaveBeenCalledWith([rows[1], rows[2]]);
  });

  it("does not show a disconnect another tab showed while it waited, and counts the other tab's mark", async () => {
    await mount();
    rows = [101, 102, 103].map((seq) => write(seq));
    disconnects = [{ credentialId: "agent-1", agentName: "Claude", agentLabel: null, createdAt: 500 }];
    await publish();
    // Three writes on screen, the notice waiting behind them.
    expect(texts()).toHaveLength(3);

    // The other tab shows it: its mark reaches this tab as a storage event.
    localStorage.setItem("tripcast.agent.disconnectSeenAt", "500");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "tripcast.agent.disconnectSeenAt", newValue: "500" })));
    await flush();
    expect(client.log.filter((r) => r.name === SUMMARY).map((r) => r.args.disconnectSeenAt)).toContain(500);

    await wait(8000);
    expect(texts()).toEqual([]);
    await wait(8000);
    expect(texts()).toEqual([]);
  });

  it("still shows a disconnect once when nothing marked it elsewhere, and marks it", async () => {
    connections = [];
    await mount();
    disconnects = [{ credentialId: "agent-1", agentName: "Claude", agentLabel: null, createdAt: 500 }];
    await publish();
    expect(texts()).toEqual(["Claude was disconnected: its sign-in was reused. Connect it again if this was you."]);
    expect(localStorage.getItem("tripcast.agent.disconnectSeenAt")).toBe("500");
    // Its own mark does not hide it again.
    await wait(4000);
    expect(texts()).toHaveLength(1);
  });

  it("shows a disconnect in StrictMode too, where effects run twice and its own mark must not hide it", async () => {
    connections = [];
    render(
      <StrictMode>
        <TripContextTestProvider value={{ viewingTripId: "trip-1" }}>
          <AgentWriteToasts token="test-token" onOpen={vi.fn()} onShowAll={vi.fn()} />
        </TripContextTestProvider>
      </StrictMode>,
    );
    await flush();
    disconnects = [{ credentialId: "agent-1", agentName: "Claude", agentLabel: null, createdAt: 500 }];
    await publish();
    expect(texts()).toEqual(["Claude was disconnected: its sign-in was reused. Connect it again if this was you."]);
    await wait(4000);
    expect(texts()).toHaveLength(1);
  });

  it("ignores unrelated storage changes", async () => {
    await mount();
    const before = client.log.length;
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "something.else", newValue: "1" })));
    await flush();
    expect(client.log.length).toBe(before);
  });
});
