import { useEffect, useState } from "react";

export const COMPACT_MAX_WIDTH = 640;
const COMPACT_QUERY = `(max-width: ${COMPACT_MAX_WIDTH - 0.02}px)`;

function readCompact(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(COMPACT_QUERY).matches
  );
}

/** True when the viewport is narrower than 640px. Re-evaluates on resize or fold via matchMedia. */
export function useIsCompactWidth(): boolean {
  const [match, setMatch] = useState(readCompact);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(COMPACT_QUERY);
    const handler = (e: MediaQueryListEvent) => setMatch(e.matches);
    mq.addEventListener("change", handler);
    setMatch(mq.matches);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return match;
}
