import { act } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DebugChip, DEFAULT_SNAPPED_EDGE, pinnedSideLeft } from "./DebugChip";
import { clearLogs, log, setEnabled, setPreset } from "./debugLogger";
import {
  resetActiveUiContextForTests,
  setActiveUiContext,
  setFloatingDebugButtonMode,
  setFloatingDebugShowSource,
} from "./activeUiContext";

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  clearLogs();
  resetActiveUiContextForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DebugChip", () => {
  it("hides when debug logging is disabled", () => {
    setEnabled(false);
    render(<DebugChip onOpen={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /open debug panel/i })).not.toBeInTheDocument();
  });

  it("updates the log count when entries arrive", () => {
    setEnabled(true);
    setPreset("normal");
    setFloatingDebugButtonMode("log-count");
    render(<DebugChip onOpen={vi.fn()} />);

    expect(screen.getByRole("button", { name: /open debug panel/i })).toHaveTextContent("0");

    act(() => {
      log("info", "Test", "action", "ui");
    });

    expect(screen.getByRole("button", { name: /open debug panel/i })).toHaveTextContent("1");
  });

  it("clears the blink timer when unmounted", () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    setEnabled(true);
    setPreset("normal");
    setFloatingDebugButtonMode("log-count");
    const { unmount } = render(<DebugChip onOpen={vi.fn()} />);

    act(() => {
      log("info", "Test", "action", "ui");
    });
    unmount();

    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it("shows compact active context as label and implementation name", () => {
    setEnabled(true);
    setFloatingDebugButtonMode("compact-context");
    setActiveUiContext("journal", {
      sheetName: "JournalSheet",
      label: "Journal",
      sourceLabel: "Dock -> Journal",
    });

    render(<DebugChip onOpen={vi.fn()} />);

    expect(screen.getByRole("button", { name: /open debug panel/i })).toHaveTextContent(
      "Debug · Journal -> JournalSheet",
    );
  });

  it("shows detailed active context and can hide source", () => {
    setEnabled(true);
    setPreset("normal");
    setFloatingDebugButtonMode("detailed-context");
    setFloatingDebugShowSource(false);
    setActiveUiContext("missions", {
      sheetName: "MissionPanel",
      label: "Missions",
      sourceLabel: "Dock -> Missions",
    });

    render(<DebugChip onOpen={vi.fn()} />);

    const button = screen.getByRole("button", { name: /open debug panel/i });
    expect(button).toHaveTextContent("Debug (0)");
    expect(button).toHaveTextContent("Active: MissionPanel");
    expect(button).not.toHaveTextContent("Source:");
  });

  it("opens on click without bubbling the click to parent UI", () => {
    setEnabled(true);
    setPreset("normal");
    setFloatingDebugButtonMode("log-count");
    const onOpen = vi.fn();
    const onParentClick = vi.fn();

    render(
      <div onClick={onParentClick}>
        <DebugChip onOpen={onOpen} />
      </div>,
    );

    const button = screen.getByRole("button", { name: /open debug panel/i });

    expect(button).toHaveAttribute("data-debug-chip");

    fireEvent.pointerDown(button, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.click(button);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("suppresses open after pointer movement crosses the drag threshold", () => {
    setEnabled(true);
    setPreset("normal");
    setFloatingDebugButtonMode("log-count");
    const onOpen = vi.fn();

    render(<DebugChip onOpen={onOpen} />);

    const button = screen.getByRole("button", { name: /open debug panel/i });

    fireEvent.pointerDown(button, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 18, clientY: 10 });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 18, clientY: 10 });
    fireEvent.click(button);

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("starts on the left edge and stays clear of the native side strip", () => {
    expect(DEFAULT_SNAPPED_EDGE).toBe("left");
    const none = { left: 0, right: 0 };
    const strip = { left: 0, right: 84 };
    expect(pinnedSideLeft("left", 475, 60, none)).toBe(12);
    expect(pinnedSideLeft("right", 475, 60, none)).toBe(403);
    // Pinned right with the 84 pt strip: the chip ends 12 pt left of the strip, never behind the bar.
    expect(pinnedSideLeft("right", 475, 60, strip)).toBe(319);
    expect(pinnedSideLeft("left", 475, 60, { left: 84, right: 0 })).toBe(96);
  });
});
