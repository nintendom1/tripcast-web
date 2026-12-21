import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentAction, AgentList, AgentRefusedRequests } from "../../convex/tripcastApi";
import type { StoredSession } from "../../lib/auth";
import { USAGE_STORAGE_MODEL } from "../../lib/usageWarning";
import { ThemeProvider } from "../../providers/ThemeProvider";
import { createFakeConvexClient, type FakeConvexClient } from "../../test/fakeConvexClient";
import { ConvexUsageScreen } from "../options/ConvexUsageScreen";
import OptionsSheet from "../options/OptionsSheet";
import AiAgentsPanel from "./AiAgentsPanel";
import { getFollowOverStory, getSwitchTrips } from "./followEditsSetting";

vi.mock("convex/react", async () => (await import("../../test/fakeConvexClient")).fakeConvexReact);
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("maplibre-gl", () => ({ default: {} }));
vi.mock("../followers/CreateInviteControl", () => ({ default: () => null }));

const NOW = Date.UTC(2026, 11, 6, 12, 0);
const DAY_MS = 24 * 60 * 60 * 1000;
const WARNING =
  "TripCast refused about 5,300 agent requests today. Something may be stuck in a loop. Check your agent apps, or revoke them.";

type Server = { list: AgentList; actions: AgentAction[]; isDone: boolean; refused: AgentRefusedRequests };
let server: Server;
let client: FakeConvexClient;

const agent = (over: Partial<AgentList["agents"][number]>): AgentList["agents"][number] => ({
  credentialId: "agent-1",
  label: null,
  name: "Claude",
  host: "claude.ai",
  connectedAt: NOW - DAY_MS,
  endsAt: null,
  allowBiometrics: false,
  allowState: false,
  lastUsedAt: null,
  usage: null,
  ...over,
});

const pool = (over: Partial<NonNullable<AgentList["pool"]>> = {}): NonNullable<AgentList["pool"]> => ({
  month: "2026-12",
  toolCalls: 412,
  writes: 0,
  protocolRequests: 0,
  day: "2026-12-06",
  dayToolCalls: 37,
  dayWrites: 0,
  dayProtocolRequests: 0,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true });
  localStorage.clear();
  server = {
    list: {
      serverAddress: "https://agents.example.test/mcp",
      pool: pool(),
      agents: [
        agent({
          label: "laptop",
          name: "Claude Code",
          lastUsedAt: NOW - 2 * 60 * 60 * 1000,
          usage: { month: "2026-12", monthToolCalls: 300, day: "2026-12-06", dayToolCalls: 30 },
        }),
        agent({ credentialId: "agent-2", name: "ChatGPT", host: "chatgpt.com", endsAt: NOW + 90 * DAY_MS }),
        agent({ credentialId: "agent-3", endsAt: NOW - 3 * DAY_MS }),
      ],
    },
    actions: [
      {
        actionId: "a1",
        credentialId: "agent-1",
        agentName: "Claude Code",
        agentLabel: "laptop",
        createdAt: NOW - 60_000,
        seq: 1,
        kind: "write",
        tool: "add_story",
        tripId: "trip-1",
        tripTitle: "Synthetic Trip",
        resultId: "result-1",
      },
      { actionId: "a2", credentialId: "agent-3", agentName: "Claude", agentLabel: null, createdAt: NOW - 120_000, seq: 0, kind: "reuse_disconnect" },
    ],
    isDone: true,
    refused: { day: "2026-12-06", count: 100, warnPerDay: 5000 },
  };
  client = createFakeConvexClient((name, args) => {
    const drop = (keep: (id: string) => boolean) => {
      server.list = { ...server.list, agents: server.list.agents.filter((a) => keep(a.credentialId)) };
      queueMicrotask(() => act(() => client.update()));
      return null;
    };
    switch (name) {
      case "agentConnections:travelerListAgents": return server.list;
      case "agentConnections:travelerGetAgentSummary":
        return { connections: server.list.agents.map(({ credentialId, endsAt }) => ({ credentialId, endsAt })), disconnects: [] };
      case "agentConnections:travelerGetRefusedAgentRequests": return server.refused;
      case "agentActions:travelerListAgentActions": return { page: server.actions, isDone: server.isDone, continueCursor: "c" };
      case "agentConnections:travelerRevokeAgent":
      case "agentConnections:travelerRemoveAgent": return drop((id) => id !== args.credentialId);
      case "agentConnections:travelerRevokeAllAgents": return drop(() => false);
      case "agentConnections:travelerSetAgentPermissions": {
        server.list = {
          ...server.list,
          agents: server.list.agents.map((a) => a.credentialId !== args.credentialId ? a : {
            ...a,
            allowBiometrics: (args.biometrics as boolean | undefined) ?? a.allowBiometrics,
            allowState: (args.state as boolean | undefined) ?? a.allowState,
          }),
        };
        queueMicrotask(() => act(() => client.update()));
        return null;
      }
      default: return undefined;
    }
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

function renderPanel() {
  const onOpenItem = vi.fn();
  render(<AiAgentsPanel token="test-token" onOpenItem={onOpenItem} />);
  return { onOpenItem };
}

const agentActive = () => client.active().filter((s) => s.name.startsWith("agent"));

function renderOptions(role: "traveler" | "follower", open = true) {
  const session: StoredSession = role === "traveler"
    ? { token: "test-token", role, sessionType: "legacy", displayName: "Traveler" }
    : { token: "follower-token", role, sessionType: "follower", username: "f1", displayName: "Follower" };
  const onOpenChange = vi.fn();
  const element = (isOpen: boolean) => (
    <ThemeProvider>
      <OptionsSheet
        open={isOpen}
        onOpenChange={onOpenChange}
        session={session}
        role={role}
        onSignOut={vi.fn()}
        onManageFollowers={vi.fn()}
        onReplayFollowerTour={vi.fn()}
        onLoggedOut={vi.fn()}
        onLocationDataCleared={vi.fn()}
        onTripDataDeleted={vi.fn()}
        onResetStarted={vi.fn()}
      />
    </ThemeProvider>
  );
  const view = render(element(open));
  return { onOpenChange, setOpen: (isOpen: boolean) => view.rerender(element(isOpen)) };
}

describe("AI agents in Options", () => {
  it("puts the row directly after Followers, and subscribes to the list only inside the sheet", async () => {
    const user = setup();
    const { onOpenChange } = renderOptions("traveler");
    const row = screen.getByRole("button", { name: /AI agents/ });
    expect(row).toHaveTextContent("2 connected");
    expect(row.previousElementSibling).toHaveTextContent("Active and pending followers");
    expect(row.nextElementSibling).toBeNull();
    expect(agentActive().map((s) => s.name)).toEqual(["agentConnections:travelerGetAgentSummary"]);

    await user.click(row);
    expect(screen.getByRole("heading", { name: "AI agents" })).toBeInTheDocument();
    expect(agentActive().map((s) => s.name)).toContain("agentConnections:travelerListAgents");

    await user.click(screen.getByRole("button", { name: /^Open: / }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says None connected", () => {
    server.list = { ...server.list, agents: [] };
    renderOptions("traveler");
    expect(screen.getByRole("button", { name: /AI agents/ })).toHaveTextContent("None connected");
  });

  it("shows a Follower nothing and asks the server nothing about agents", () => {
    renderOptions("follower");
    expect(screen.queryByText("AI agents")).not.toBeInTheDocument();
    expect(client.log.filter((r) => r.name.startsWith("agent"))).toEqual([]);
  });

  it("holds no agent subscription while Options is closed", () => {
    const { setOpen } = renderOptions("traveler", false);
    expect(client.log.filter((r) => r.name.startsWith("agent"))).toEqual([]);
    setOpen(true);
    expect(agentActive()).toHaveLength(1);
  });
});

describe("AiAgentsPanel", () => {
  it("shows the address, pool, agent rows, switches and activity", () => {
    renderPanel();
    expect(screen.getByText("https://agents.example.test/mcp")).toBeInTheDocument();
    expect(screen.getByText("Add this address as a custom MCP server in your agent app.")).toBeInTheDocument();
    expect(screen.getByText("412 / 6,000 this month · 37 today")).toBeInTheDocument();
    expect(screen.queryByText("limit reached")).not.toBeInTheDocument();
    expect(screen.getByText("laptop")).toBeInTheDocument();
    expect(screen.getByText("Claude Code · claude.ai · until revoked · last used 2h ago")).toBeInTheDocument();
    expect(screen.getByText("30 today · 300 this month")).toBeInTheDocument();
    expect(screen.getByText("chatgpt.com · ends in 90 days · never used")).toBeInTheDocument();
    expect(screen.getByText("access ended")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Claude" })).toBeInTheDocument();
    expect(screen.getByText("Open what an agent writes while TripCast is open. Saved on this device.")).toBeInTheDocument();
    expect(screen.getByText("Switch to the agent's trip, then open the item. Needs Follow AI Edits. Saved on this device.")).toBeInTheDocument();
    expect(screen.getByText("Claude Code (laptop) · added a story · Synthetic Trip")).toBeInTheDocument();
    expect(screen.getByText("Claude was disconnected: its sign-in was reused")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open/ })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers Load more and re-renders last used while open", () => {
    server.isDone = false;
    renderPanel();
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(60 * 60 * 1000));
    expect(screen.getByText(/last used 3h ago/)).toBeInTheDocument();
  });

  it.each([
    [{ dayToolCalls: 400 }, "Tool calls: Today's limit. Frees up at 00:00 UTC."],
    [{ toolCalls: 6000 }, "Tool calls: Month's limit. Frees up on 1 Jan, 00:00 UTC."],
    [{ dayWrites: 100 }, "Writes: Today's limit. Frees up at 00:00 UTC."],
    [{ protocolRequests: 1500 }, "Protocol requests: Month's limit. Frees up on 1 Jan, 00:00 UTC."],
  ])("badges a reached limit: %o", (over, line) => {
    server.list = { ...server.list, pool: pool(over) };
    renderPanel();
    expect(screen.getByText("limit reached")).toBeInTheDocument();
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it("uses the limits the server returns", () => {
    const limit = { month: 100, daily: 10, dayMax: 20 };
    server.list = { ...server.list, limits: { toolCalls: limit, writes: limit, protocolRequests: limit } };
    renderPanel();
    expect(screen.getByText(/ \/ 100 this month · /)).toBeInTheDocument();
    // The fixture's month already exceeds 100 tool calls: the badge uses the server's limit too.
    expect(screen.getByText("limit reached")).toBeInTheDocument();
    expect(screen.getByText(/^Tool calls: Month's limit/)).toBeInTheDocument();
  });

  it("counts a stored earlier day and month as 0", () => {
    server.list = { ...server.list, pool: pool({ month: "2026-11", toolCalls: 6000, day: "2026-11-30", dayToolCalls: 400 }) };
    renderPanel();
    expect(screen.getByText("0 / 6,000 this month · 0 today")).toBeInTheDocument();
    expect(screen.queryByText("limit reached")).not.toBeInTheDocument();
  });

  it("copies the address and says Copied, also with no agents", async () => {
    server.list = { ...server.list, agents: [] };
    server.actions = [];
    const user = setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    renderPanel();
    expect(screen.getByText("No AI agents connected.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revoke all agents" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("https://agents.example.test/mcp");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("keeps Also switch trips disabled until Follow AI Edits is on, and keeps its value", async () => {
    const user = setup();
    renderPanel();
    const follow = screen.getByRole("switch", { name: "Follow AI Edits" });
    const trips = screen.getByRole("switch", { name: "Also switch trips" });
    expect(follow).not.toBeChecked();
    expect(trips).not.toBeChecked();
    expect(trips).toBeDisabled();
    await user.click(follow);
    await user.click(trips);
    expect(getSwitchTrips()).toBe(true);
    await user.click(follow);
    expect(getSwitchTrips()).toBe(false);
    expect(trips).toBeDisabled();
    await user.click(follow);
    expect(trips).toBeChecked();
  });

  it("revokes one agent after the dialog, keeps its activity, and removes an ended one", async () => {
    const user = setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Revoke laptop" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Revoke laptop?")).toBeInTheDocument();
    expect(within(dialog).getByText("It stops working at once. You stay signed in.")).toBeInTheDocument();
    expect(client.log.some((r) => r.kind === "mutation")).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Revoke laptop" })).not.toBeInTheDocument());
    expect(screen.getByText("Claude Code (laptop) · added a story · Synthetic Trip")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove Claude" }));
    await waitFor(() => expect(screen.queryByText("access ended")).not.toBeInTheDocument());
    expect(client.log.filter((r) => r.kind === "mutation").map((r) => [r.name, r.args.credentialId])).toEqual([
      ["agentConnections:travelerRevokeAgent", "agent-1"],
      ["agentConnections:travelerRemoveAgent", "agent-3"],
    ]);
  });

  it("revokes all agents after the dialog", async () => {
    const user = setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Revoke all agents" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Revoke all agents?")).toBeInTheDocument();
    expect(within(dialog).getByText("Every agent stops working at once. You and your Followers stay signed in.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Revoke all" }));
    expect(await screen.findByText("No AI agents connected.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revoke all agents" })).not.toBeInTheDocument();
  });

  it("says so when a revoke fails", async () => {
    const original = client.mutation;
    client.mutation = () => Promise.reject(new Error("Server Error"));
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Revoke all agents" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Revoke all" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Action failed. Please try again.");
    client.mutation = original;
  });
});

describe.each([
  {
    name: "Share biometrics",
    other: "Share my state",
    arg: "biometrics",
    field: "allowBiometrics",
    detail: "Heart rate, sleep, steps and more",
    title: "Share biometrics with laptop?",
    text: "It can read your heart rate, sleep, steps, active minutes and biometrics note, including what you already saved. This is sent to the company that runs the agent.",
  },
  {
    name: "Share my state",
    other: "Share biometrics",
    arg: "state",
    field: "allowState",
    detail: "Mood, energy, stress and more",
    title: "Share your state with laptop?",
    text: "It can read your mood, energy, stomach, stress, schedule pressure, status note and emoji, including what you already saved. This is sent to the company that runs the agent.",
  },
] as const)("$name switch", ({ name, other, arg, field, detail, title, text }) => {
  const stopped = "Sharing stopped. This does not remove anything the agent already read.";
  const toggle = () => screen.getByRole("switch", { name: `${name} with laptop` });
  const sent = () => client.log.filter((r) => r.kind === "mutation").map((r) => [r.name, r.args]);
  const call = (allow: boolean) => [
    "agentConnections:travelerSetAgentPermissions",
    { token: "test-token", credentialId: "agent-1", [arg]: allow },
  ];
  const allowFirst = () => {
    server.list = {
      ...server.list,
      agents: server.list.agents.map((a) => a.credentialId === "agent-1" ? { ...a, [field]: true } : a),
    };
  };

  it("is off for each live agent and absent for an ended one", () => {
    renderPanel();
    const switches = screen.getAllByRole("switch", { name: new RegExp(`^${name} with `) });
    expect(switches.map((s) => s.getAttribute("aria-label"))).toEqual([`${name} with laptop`, `${name} with ChatGPT`]);
    for (const s of switches) expect(s).not.toBeChecked();
    expect(screen.getAllByText(detail)).toHaveLength(2);
  });

  it("is absent when the list does not report the permission", () => {
    server.list = { ...server.list, agents: [agent({ [field]: undefined })] };
    renderPanel();
    expect(screen.queryByRole("switch", { name: `${name} with Claude` })).not.toBeInTheDocument();
  });

  it("asks before turning on, and Cancel changes nothing", async () => {
    const user = setup();
    renderPanel();
    await user.click(toggle());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(title)).toBeInTheDocument();
    expect(within(dialog).getByText(text)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent()).toEqual([]);
    expect(toggle()).not.toBeChecked();
  });

  it("turns on after Share, for that agent and permission only", async () => {
    const user = setup();
    renderPanel();
    await user.click(toggle());
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Share" }));
    await waitFor(() => expect(toggle()).toBeChecked());
    expect(sent()).toEqual([call(true)]);
    expect(screen.getByRole("switch", { name: `${other} with laptop` })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: `${name} with ChatGPT` })).not.toBeChecked();
    expect(screen.queryByText(stopped)).not.toBeInTheDocument();
  });

  it("turns off at once and says what that does not undo", async () => {
    allowFirst();
    const user = setup();
    renderPanel();
    await user.click(toggle());
    await waitFor(() => expect(toggle()).not.toBeChecked());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(sent()).toEqual([call(false)]);
    expect(screen.getByRole("status")).toHaveTextContent(stopped);
  });

  it("drops the line when the same permission is switched back on elsewhere", async () => {
    allowFirst();
    const user = setup();
    renderPanel();
    await user.click(toggle());
    expect(await screen.findByText(stopped)).toBeInTheDocument();
    allowFirst();
    act(() => client.update());
    await waitFor(() => expect(toggle()).toBeChecked());
    expect(screen.queryByText(stopped)).not.toBeInTheDocument();
  });

  it.each([false, true])("keeps the old value when saving fails (was %s)", async (was) => {
    if (was) allowFirst();
    client.mutation = () => Promise.reject(new Error("Server Error"));
    const user = setup();
    renderPanel();
    await user.click(toggle());
    if (!was) await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Share" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Action failed. Please try again.");
    expect(toggle()).toHaveProperty("checked", was);
    expect(screen.queryByText(stopped)).not.toBeInTheDocument();
  });
});

describe("refused agent requests warning", () => {
  const usageScreen = (role: "traveler" | "follower") => (
    <ConvexUsageScreen
      role={role}
      ledger={null}
      storageModel={USAGE_STORAGE_MODEL}
      photoEgressBytes={0}
      nowMs={NOW}
      uploadsPaused={false}
      onResetCounters={vi.fn()}
      agentWarningToken="test-token"
    />
  );

  it("shows on the sheet and on Convex Usage past the threshold", () => {
    server.refused = { day: "2026-12-06", count: 5300, warnPerDay: 5000 };
    renderPanel();
    render(usageScreen("traveler"));
    expect(screen.getAllByRole("alert").map((el) => el.textContent)).toEqual([WARNING, WARNING]);
  });

  it("stays away below the threshold, for another day, and for a Follower", () => {
    renderPanel();
    server.refused = { day: "2026-12-05", count: 9000, warnPerDay: 5000 };
    render(usageScreen("traveler"));
    server.refused = { day: "2026-12-06", count: 9000, warnPerDay: 5000 };
    client.log.length = 0;
    render(usageScreen("follower"));
    expect(client.log).toEqual([]);
  });
});

describe("AiAgentsPanel story tools and navigation", () => {
  const entry = (tool: string, tripTitle: string | null = "Synthetic Trip"): AgentAction => ({
    ...(server.actions[0] as Extract<AgentAction, { kind: "write" }>),
    actionId: `action-${tool}`,
    tool,
    tripTitle,
  });

  it("names the four new actions, and offers Open for all but a delete", () => {
    server.actions = [entry("update_story"), entry("delete_story"), entry("focus_story"), entry("focus_map")];
    renderPanel();
    expect(screen.getByText("Claude Code (laptop) · updated a story · Synthetic Trip")).toBeInTheDocument();
    expect(screen.getByText("Claude Code (laptop) · deleted a story · Synthetic Trip")).toBeInTheDocument();
    expect(screen.getByText("Claude Code (laptop) · showed a story · Synthetic Trip")).toBeInTheDocument();
    expect(screen.getByText("Claude Code (laptop) · showed a place on the map · Synthetic Trip")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open: / })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /^Open: .*deleted a story/ })).not.toBeInTheDocument();
  });

  it("opens the item of an edit from Activity", async () => {
    server.actions = [entry("update_story")];
    const { onOpenItem } = renderPanel();
    await setup().click(screen.getByRole("button", { name: /^Open: .*updated a story/ }));
    expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ tool: "update_story" }));
  });

  it("has a third switch, off by default, that needs Follow AI Edits and keeps its value", async () => {
    const user = setup();
    renderPanel();
    const follow = screen.getByRole("switch", { name: "Follow AI Edits" });
    const over = screen.getByRole("switch", { name: "Allow AI navigation while viewing a story" });
    expect(screen.getByText("An agent's change can replace a Story you are reading. Needs Follow AI Edits. Saved on this device.")).toBeInTheDocument();
    expect(over).not.toBeChecked();
    expect(over).toBeDisabled();

    await user.click(follow);
    await user.click(over);
    expect(getFollowOverStory()).toBe(true);
    expect(localStorage.getItem("tripcast.agent.followOverStory")).toBe("true");

    await user.click(follow);
    expect(getFollowOverStory()).toBe(false);
    expect(over).toBeDisabled();
    await user.click(follow);
    expect(over).toBeChecked();
  });
});
