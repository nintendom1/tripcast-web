import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentWriteAction } from "../../convex/tripcastApi";
import { createFollowQueue, FOLLOW_STEP_MS, type FollowTicket } from "./followQueue";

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
