import { useEffect, useRef, useState } from "react";

/** Scrolls to a Mission's row after it has rendered and highlights it for two seconds. */
export function useMissionHighlight() {
  const [highlightedMissionId, setHighlightedMissionId] = useState<string | null>(null);
  const highlightTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  function clearHighlightTimers() {
    for (const timer of highlightTimersRef.current) {
      clearTimeout(timer);
    }
    highlightTimersRef.current = [];
  }

  useEffect(() => {
    return () => {
      for (const timer of highlightTimersRef.current) {
        clearTimeout(timer);
      }
      highlightTimersRef.current = [];
    };
  }, []);

  function queueMissionHighlight(id: string) {
    clearHighlightTimers();
    const scrollTimer = setTimeout(() => {
      document
        .querySelector(`[data-mission-id="${id}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      setHighlightedMissionId(id);
      const clearTimer = setTimeout(() => setHighlightedMissionId(null), 2000);
      highlightTimersRef.current = [clearTimer];
    }, 100);
    highlightTimersRef.current = [scrollTimer];
  }

  return { highlightedMissionId, queueMissionHighlight };
}
