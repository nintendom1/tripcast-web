import { useState, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Trash2,
} from "lucide-react";
import type { DebugLogger } from "../../debug/useDebugLogger";
import { tripcastApi } from "../../convex/tripcastApi";
import type {
  CloakingPin,
} from "../../convex/tripcastApi";
import { OptionsSection, OptionsGroup, OptionsSegmentedControl } from "./OptionsRows";

const TIMEOUT_OPTIONS = [
  { value: "0", label: "Off" },
  { value: "5", label: "5 min" },
  { value: "15", label: "15 min" },
  { value: "30", label: "30 min" },
];

const RADIUS_OPTIONS = [
  { value: "100", label: "100 m" },
  { value: "200", label: "200 m" },
  { value: "500", label: "500 m" },
  { value: "1000", label: "1 km" },
];

export function CloakingPinsSheet({ token, log }: { token: string; log: DebugLogger }) {
  const pins = useQuery(tripcastApi.cloakingPins.travelerListCloakingPins, { token });
  const deletePin = useMutation(tripcastApi.cloakingPins.travelerDeleteCloakingPin);

  const [timeoutMinutes, setTimeoutMinutes] = useState<string>(() => {
    try { return localStorage.getItem("tripcast.cloaking.autoDisableGpsTimeoutMinutes") ?? "5"; } catch { return "5"; }
  });
  const [defaultRadius, setDefaultRadius] = useState<string>(() => {
    try { return localStorage.getItem("tripcast.cloaking.defaultCloakingRadiusMeters") ?? "200"; } catch { return "200"; }
  });

  useEffect(() => {
    log.logInteraction("cloaking-pins:settings:open");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleTimeoutChange(value: string) {
    setTimeoutMinutes(value);
    try { localStorage.setItem("tripcast.cloaking.autoDisableGpsTimeoutMinutes", value); } catch { /* storage unavailable */ }
  }

  function handleRadiusChange(value: string) {
    setDefaultRadius(value);
    try { localStorage.setItem("tripcast.cloaking.defaultCloakingRadiusMeters", value); } catch { /* storage unavailable */ }
  }

  function handleDelete(pin: CloakingPin) {
    log.logInteraction("cloaking-pins:delete", { pinId: pin._id });
    deletePin({ token, pinId: pin._id }).catch((err: unknown) => {
      log.error("cloaking-pins:delete:error", "mutation", {
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }

  const resolvedTimeoutValue = TIMEOUT_OPTIONS.some((o) => o.value === timeoutMinutes) ? timeoutMinutes : "5";
  const resolvedRadiusValue = RADIUS_OPTIONS.some((o) => o.value === defaultRadius) ? defaultRadius : "200";

  return (
    <div className="grid gap-8">
      <OptionsSection label="Preferences">
        <OptionsGroup>
          <div className="px-4 py-3 sm:px-5">
            <p className="mb-3 text-base font-medium text-[var(--ink-1)]">Auto-pause timeout</p>
            <OptionsSegmentedControl
              value={resolvedTimeoutValue}
              options={TIMEOUT_OPTIONS}
              onChange={handleTimeoutChange}
            />
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="mb-3 text-base font-medium text-[var(--ink-1)]">Default zone radius</p>
            <OptionsSegmentedControl
              value={resolvedRadiusValue}
              options={RADIUS_OPTIONS}
              onChange={handleRadiusChange}
            />
          </div>
        </OptionsGroup>
      </OptionsSection>

      <OptionsSection label="Active Zones">
        {pins === undefined ? null : pins.length === 0 ? (
          <p className="text-sm text-[var(--ink-3)]">
            No zones yet. Right-click or long-press the map to add one.
          </p>
        ) : (
          <OptionsGroup>
            {pins.map((pin) => (
              <div
                key={pin._id}
                className="flex min-h-16 items-center gap-4 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-base font-medium text-[var(--ink-1)]">
                    {pin.label ?? `${pin.lat.toFixed(4)}, ${pin.lon.toFixed(4)}`}
                  </p>
                  <p className="text-sm text-[var(--ink-3)]">
                    {pin.radiusMeters >= 1000
                      ? `${(pin.radiusMeters / 1000).toFixed(1)} km radius`
                      : `${pin.radiusMeters} m radius`}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Delete cloaking zone"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[var(--ink-3)] hover:bg-[var(--meter-track)] hover:text-[var(--ink-danger)]"
                  onClick={() => handleDelete(pin)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            ))}
          </OptionsGroup>
        )}
      </OptionsSection>
    </div>
  );
}
