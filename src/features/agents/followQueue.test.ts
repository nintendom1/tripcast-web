import { fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentWriteAction } from "../../convex/tripcastApi";
import { setFollowEdits, setFollowOverStory } from "./followEditsSetting";
import { createFollowQueue, FOLLOW_STEP_MS, isWantedWrite, NAVIGATION_MAX_AGE_MS, type FollowTicket } from "./followQueue";
import { useIsBusy } from "./useIsBusy";

const write = (resultId: string) => ({ resultId }) as AgentWriteAction;

let opened: string[];
let tickets: FollowTicket[];
let queue: ReturnType<typeof createFollowQueue>;
let end: () => void;
let dialog: HTMLElement | null;

function showDialog() {
  dialog = document.body.appendChild(document.createElement("div"));
  dialog.setAttribute("role", "dialog");
}

beforeEach(() => {
  vi.useFakeTimers();
  opened = [];
  tickets = [];
  dialog = null;
  queue = createFollowQueue((item, ticket) => {
    if (item.resultId.startsWith("skip")) return false;
    opened.push(item.resultId);
    tickets.push(ticket);
    return true;
  });
  end = queue.start();
});

afterEach(() => {
  end();
  dialog?.remove();
  vi.useRealTimers();
});

describe("follow queue", () => {
  it("opens writes in order, 5 seconds apart, including ones that arrive meanwhile", () => {
    queue.push([write("a"), write("b")]);
    expect(opened).toEqual(["a"]);
    vi.advanceTimersByTime(FOLLOW_STEP_MS - 1);
    queue.push([write("c")]);
    expect(opened).toEqual(["a"]);
    vi.advanceTimersByTime(1);
    expect(opened).toEqual(["a", "b"]);
    vi.advanceTimersByTime(FOLLOW_STEP_MS);
    expect(opened).toEqual(["a", "b", "c"]);
    expect(FOLLOW_STEP_MS).toBe(5000);
  });

  it("moves straight past a write that is not to be opened", () => {
    queue.push([write("skip-1"), write("b")]);
    expect(opened).toEqual(["b"]);
  });

  it.each([
    ["tap", () => new Event("pointerdown")],
    ["drag", () => new Event("touchstart")],
    ["scroll", () => new Event("wheel")],
    ["key press", () => new KeyboardEvent("keydown")],
  ])("a %s stops it and clears the queue, even when the target swallows the event", (_, event) => {
    const target = document.body.appendChild(document.createElement("div"));
    queue.push([write("a"), write("b")]);
    const sent = event();
    target.addEventListener(sent.type, (e) => e.stopPropagation());
    target.dispatchEvent(sent);
    // A tap ends with the finger lifting.
    target.dispatchEvent(new Event("pointerup", { bubbles: true }));
    target.remove();
    expect(tickets[0].isCurrent()).toBe(false);
    vi.advanceTimersByTime(3 * FOLLOW_STEP_MS);
    expect(opened).toEqual(["a"]);
    // A later write starts afresh.
    queue.push([write("c")]);
    expect(opened).toEqual(["a", "c"]);
  });

  it("opens nothing while busy, and does not keep the write for later", () => {
    showDialog();
    queue.push([write("a")]);
    dialog!.remove();
    vi.advanceTimersByTime(FOLLOW_STEP_MS);
    expect(opened).toEqual([]);
  });

  it.each(["pointerup", "pointercancel"])("opens nothing while a pointer is already down, until %s", (ending) => {
    const pointer = (type: string) => window.dispatchEvent(Object.assign(new Event(type), { pointerId: 7 }));
    pointer("pointerdown");
    queue.push([write("a")]);
    expect(opened).toEqual([]);
    pointer(ending);
    queue.push([write("b")]);
    expect(opened).toEqual(["b"]);
  });

  it("recovers from a lost pointerup on the next primary press, on blur, or when hidden", () => {
    const pointer = (type: string, pointerId: number, isPrimary = true) =>
      window.dispatchEvent(Object.assign(new Event(type), { pointerId, isPrimary }));
    pointer("pointerdown", 1); // its pointerup never arrives
    pointer("pointerdown", 2); // a new gesture
    pointer("pointerup", 2);
    queue.push([write("a")]);
    expect(opened).toEqual(["a"]);

    pointer("pointerdown", 3); // lost again
    window.dispatchEvent(new Event("blur"));
    queue.push([write("b")]);
    expect(opened).toEqual(["a", "b"]);
  });

  it("checks busy again before each step and then clears the queue", () => {
    queue.push([write("a"), write("b"), write("c")]);
    showDialog();
    vi.advanceTimersByTime(FOLLOW_STEP_MS);
    dialog!.remove();
    vi.advanceTimersByTime(3 * FOLLOW_STEP_MS);
    expect(opened).toEqual(["a"]);
  });
});

describe("navigation writes", () => {
  const tool = (name: string, resultId = name) => ({ resultId, tool: name }) as AgentWriteAction;
  let reading: ReturnType<typeof renderHook>;

  beforeEach(() => {
    localStorage.clear();
    // A Story the Traveler opened and is reading: its sheet is on the page.
    reading = renderHook(() => useIsBusy({}, { storyDetail: true }));
    showDialog();
    dialog!.dataset.role = "story-detail";
  });
  afterEach(() => reading.unmount());

  it.each(["focus_story", "focus_map"])("%s may replace a Story being read, whatever the setting", (name) => {
    queue.push([tool(name)]);
    expect(opened).toEqual([name]);
  });

  it.each(["add_story", "update_story", "create_mission", "set_current_activity"])(
    "%s waits for the Traveler: it does not replace a Story being read",
    (name) => {
      queue.push([tool(name)]);
      expect(opened).toEqual([]);
    },
  );

  it("lets any tool replace a Story being read once the Traveler allows it, but only with Follow AI Edits on", () => {
    setFollowOverStory(true);
    queue.push([tool("add_story")]);
    expect(opened).toEqual([]);
    setFollowEdits(true);
    queue.push([tool("add_story")]);
    expect(opened).toEqual(["add_story"]);
  });

  it("still stops at a form, a dialog, an editor or a finger on the screen", () => {
    const extra = document.body.appendChild(document.createElement("div"));
    extra.setAttribute("role", "dialog");
    queue.push([tool("focus_story")]);
    expect(opened).toEqual([]);
    extra.remove();

    const editor = renderHook(() => useIsBusy({ storyEditing: true }));
    queue.push([tool("focus_map")]);
    expect(opened).toEqual([]);
    editor.unmount();

    fireEvent.pointerDown(document.body, { pointerId: 1, isPrimary: true });
    queue.push([tool("focus_story")]);
    expect(opened).toEqual([]);
  });
});

describe("which writes are shown at all", () => {
  const NOW = 1_000_000;
  const at = (name: string, age: number) => ({ tool: name, createdAt: NOW - age });

  it.each(["focus_story", "focus_map"])("drops %s while Follow AI Edits is off", (name) => {
    expect(isWantedWrite(at(name, 0), NOW, false)).toBe(false);
    expect(isWantedWrite(at(name, 0), NOW, true)).toBe(true);
  });

  it("drops a navigation write older than 60 seconds, and only a navigation write", () => {
    expect(NAVIGATION_MAX_AGE_MS).toBe(60_000);
    expect(isWantedWrite(at("focus_map", 60_000), NOW, true)).toBe(true);
    expect(isWantedWrite(at("focus_map", 60_001), NOW, true)).toBe(false);
    expect(isWantedWrite(at("focus_story", 61_000), NOW, true)).toBe(false);
    for (const name of ["add_story", "update_story", "delete_story", "create_mission", "set_current_activity", "unknown_tool"]) {
      expect(isWantedWrite(at(name, 24 * 60 * 60 * 1000), NOW, false)).toBe(true);
    }
  });
});
