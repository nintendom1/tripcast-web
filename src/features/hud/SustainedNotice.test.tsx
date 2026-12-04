import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NativePublishingPhase } from "../../native/nativePublishingState";
import { ACTIVITY_NOTICE_DELAY_MS, breadcrumbNoticeDelayMs, SYNCING_NOTICE_DELAY_MS } from "./noticeDelay";
import { SustainedNotice } from "./SustainedNotice";

const notice = (when: boolean, delayMs: number) => (
  <SustainedNotice when={when} delayMs={delayMs}>notice</SustainedNotice>
);
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe.each([
  ["activity", ACTIVITY_NOTICE_DELAY_MS],
  ["syncing", breadcrumbNoticeDelayMs("syncing", false)],
])("SustainedNotice (%s)", (_name, delayMs) => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does not show for a transient state", () => {
    const view = render(notice(true, delayMs));
    expect(screen.queryByText("notice")).toBeNull();
    advance(1_000);
    expect(screen.queryByText("notice")).toBeNull();
    view.rerender(notice(false, delayMs));
    advance(10_000);
    expect(screen.queryByText("notice")).toBeNull();
  });

  it("shows once the state lasts, hides at once, and waits again next time", () => {
    const view = render(notice(true, delayMs));
    advance(delayMs);
    expect(screen.getByText("notice")).toBeTruthy();
    view.rerender(notice(false, delayMs));
    expect(screen.queryByText("notice")).toBeNull();
    view.rerender(notice(true, delayMs));
    expect(screen.queryByText("notice")).toBeNull();
  });
});

describe("breadcrumbNoticeDelayMs", () => {
  it("delays only a plain syncing phase", () => {
    expect(breadcrumbNoticeDelayMs("syncing", false)).toBe(SYNCING_NOTICE_DELAY_MS);
    expect(breadcrumbNoticeDelayMs("syncing", true)).toBe(0);
    const immediate: NativePublishingPhase[] = ["offline", "storage-error", "paused", "sign-in-expired", "retrying"];
    for (const phase of immediate) expect(breadcrumbNoticeDelayMs(phase, false)).toBe(0);
  });
});
