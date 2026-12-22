import { useState } from "react";
import { useMutation } from "convex/react";
import { EyeOff, Trash2 } from "lucide-react";
import { tripcastApi, type CloakingPin } from "../../convex/tripcastApi";

const CLOAKING_RADIUS_OPTIONS = [
  { value: 100, label: "100 m" },
  { value: 200, label: "200 m" },
  { value: 500, label: "500 m" },
  { value: 1000, label: "1 km" },
];

export function CloakingPinSheet({
  pin,
  token,
  onClose,
  onDeleted,
}: {
  pin: CloakingPin;
  token: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [labelInput, setLabelInput] = useState(pin.label ?? "");
  const [radiusMeters, setRadiusMeters] = useState(pin.radiusMeters);
  const updatePin = useMutation(tripcastApi.cloakingPins.travelerUpdateCloakingPin);
  const deletePin = useMutation(tripcastApi.cloakingPins.travelerDeleteCloakingPin);

  const isDirty = labelInput !== (pin.label ?? "") || radiusMeters !== pin.radiusMeters;

  function handleSave() {
    updatePin({ token, pinId: pin._id, radiusMeters, label: labelInput.trim() || undefined })
      .then(onClose)
      .catch(() => {});
  }

  function handleDelete() {
    deletePin({ token, pinId: pin._id }).catch(() => {});
    onDeleted();
  }

  return (
    <div className="flex flex-col gap-5 px-4 pb-6 pt-4">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#6b7280] text-white shadow-sm">
          <EyeOff className="h-4 w-4" />
        </span>
        <div>
          <h2 className="font-[var(--font-display)] text-lg font-extrabold tracking-tight text-[var(--ink-1)]">
            Cloaking Zone
          </h2>
          <p className="text-xs text-[var(--ink-3)]">
            {pin.lat.toFixed(5)}, {pin.lon.toFixed(5)}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-[var(--ink-2)]">Label (optional)</label>
        <input
          type="text"
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
          placeholder="e.g. Home, Hotel"
          maxLength={60}
          className="w-full rounded-lg border border-[var(--line-soft)] bg-[var(--bg-paper-2)] px-3 py-2 text-sm text-[var(--ink-1)] placeholder:text-[var(--ink-3)] focus:outline-none focus:ring-2 focus:ring-[#7a9cdc]"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-[var(--ink-2)]">Zone radius</label>
        <div className="flex gap-1.5">
          {CLOAKING_RADIUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`flex-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                radiusMeters === opt.value
                  ? "border-[#7a9cdc] bg-[#7a9cdc] text-white"
                  : "border-[var(--line-soft)] bg-[var(--bg-paper-2)] text-[var(--ink-2)] hover:bg-[var(--bg-paper-3)]"
              }`}
              onClick={() => setRadiusMeters(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {isDirty && (
          <button
            className="w-full rounded-lg bg-[#7a9cdc] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            onClick={handleSave}
          >
            Save changes
          </button>
        )}
        <button
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-500 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
          onClick={handleDelete}
        >
          <Trash2 className="h-4 w-4" />
          Delete zone
        </button>
      </div>
    </div>
  );
}
