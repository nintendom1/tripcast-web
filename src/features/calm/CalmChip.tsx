import "./calm.css";
import { LABELS } from "../../copy/terminology";
import { wakeCalm } from "./calmMode";
import { useIsCalm } from "./useCalmMode";

/** Shown only while calm. Any touch wakes (the driver listens on window); the button covers keyboard activation. */
export function CalmChip({ calm }: { calm?: boolean }) {
  const isCalm = useIsCalm();
  if (!(calm ?? isCalm)) return null;
  return (
    <button type="button" role="status" className="calm-chip" onClick={wakeCalm}>
      {LABELS.calm.chip}
    </button>
  );
}
