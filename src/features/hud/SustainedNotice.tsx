import type { ReactNode } from "react";
import { useSustained } from "./noticeDelay";

/** Renders `children` once `when` has lasted `delayMs` (0 renders at once). */
export function SustainedNotice({ when, delayMs, children }: { when: boolean; delayMs: number; children: ReactNode }) {
  return useSustained(when, delayMs) ? <>{children}</> : null;
}
