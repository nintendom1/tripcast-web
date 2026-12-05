import { useConvex } from "convex/react";
import { useEffect, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Capacitor } from "@capacitor/core";

import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { tripcastApi, type AppVersionStatus } from "../../convex/tripcastApi";

const COOLDOWN_MS = 60 * 60 * 1000;
// An offline Convex client keeps a query waiting instead of rejecting it.
const TIMEOUT_MS = 10_000;
const FULL_SHA = /^[0-9a-f]{40}$/;

/** The last successful check, and the build that made it. */
type Check = { checkedAt: number; build: string; status: AppVersionStatus };
type Client = ReturnType<typeof useConvex>;

// `typeof`: the test runner does not load vite.config.ts, so the constant is absent there.
const buildCommit = () => (typeof __APP_COMMIT__ === "string" ? __APP_COMMIT__ : "dev");
// Scoped to the deployment, so one environment never shows another's answer.
const cacheKey = () => `tripcast.appVersion:${import.meta.env.VITE_CONVEX_URL ?? ""}`;
const shortSha = (sha: string | undefined) => (!sha ? "unknown" : FULL_SHA.test(sha) ? sha.slice(0, 7) : sha);

function isStatus(value: unknown): value is AppVersionStatus {
  const status = value as AppVersionStatus | null | undefined;
  if (typeof status?.runningBackendCommit !== "string") return false;
  const registered = status.registered;
  return registered === null || (typeof registered?.version === "number" && typeof registered.frontendCommit === "string");
}

function readCheck(): Check | null {
  try {
    const check = JSON.parse(localStorage.getItem(cacheKey()) ?? "null") as Check | null;
    return typeof check?.checkedAt === "number" && isStatus(check.status) ? check : null;
  } catch {
    return null;
  }
}

/** A check made by another build is never fresh: after an update it may still name the old production frontend. */
function isFresh(check: Check | null): boolean {
  if (!check || check.build !== buildCommit()) return false;
  const age = Date.now() - check.checkedAt;
  return age >= 0 && age < COOLDOWN_MS;
}

let inFlight: Promise<Check> | null = null;

/** One `getAppVersion` request at a time; only a success is cached. */
function requestCheck(client: Client): Promise<Check> {
  inFlight ??= new Promise<AppVersionStatus>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("version check timed out")), TIMEOUT_MS);
    Promise.resolve()
      .then(() => client.query(tripcastApi.appVersion.getAppVersion, {}))
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  })
    .then((status) => {
      if (!isStatus(status)) throw new Error("unexpected version response");
      const check = { checkedAt: Date.now(), build: buildCommit(), status };
      try {
        localStorage.setItem(cacheKey(), JSON.stringify(check));
      } catch { /* private window or full storage: the answer still shows */ }
      return check;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function AppVersionDetails() {
  const client = useConvex();
  const [check, setCheck] = useState(readCheck);
  const [pending, setPending] = useState(() => !isFresh(check));
  const [failed, setFailed] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const [copyLabel, setCopyLabel] = useState("Copy version info");

  function settle(request: Promise<Check>) {
    request
      .then(setCheck, () => setFailed(true))
      .finally(() => setPending(false));
  }

  // Runs when this section mounts, which is only while Options is open. No subscription, timer or resume hook.
  useEffect(() => {
    if (!isFresh(readCheck())) settle(requestCheck(client));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function checkNow() {
    setPending(true);
    setFailed(false);
    settle(requestCheck(client));
  }

  const build = buildCommit();
  const registered = check?.status.registered ?? null;
  const production = registered?.frontendCommit;
  const verifiable = check?.build === build && !!production && FULL_SHA.test(production);
  const outdated = build !== "dev" && verifiable && production !== build;
  const native = Capacitor.isNativePlatform();
  const version = registered ? `Latest release: Tripcast v${registered.version}` : check ? "Not yet versioned" : "Version unknown";

  let statusText: string | null = null;
  if (build === "dev") statusText = "Development build";
  else if (outdated) statusText = native ? "Update the app from TestFlight/Xcode" : "A new version is available";
  else if (pending) statusText = "Checking…";
  else if (!failed) statusText = !check ? "Not checked" : verifiable ? "Up to date as of the last check" : "Unable to verify";

  const rows = [
    ["This build", build],
    ["Production frontend", production],
    ["Backend", check?.status.runningBackendCommit],
  ] as const;
  const checkedAt = check ? new Date(check.checkedAt).toLocaleString() : "never";

  function copy() {
    const text = [
      version,
      ...rows.map(([label, sha]) => `${label}: ${sha ?? "unknown"}`),
      `Last checked: ${checkedAt}`,
    ].join("\n");
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => setCopyLabel("Copied"), () => setCopyLabel("Copy failed"));
  }

  return (
    <div className="grid gap-3 rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] p-4 text-sm text-[var(--ink-2)] shadow-sm sm:p-5">
      <p className="text-base font-medium text-[var(--ink-1)]">{version}</p>
      <div role="status" className="grid gap-1">
        {statusText ? <p>{statusText}</p> : null}
        {failed ? <p>Unable to verify: the update check failed.</p> : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([label, sha]) => (
          <div key={label} className="contents">
            <dt className="text-[var(--ink-3)]">{label}</dt>
            <dd className="font-[var(--font-mono)]">{shortSha(sha)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[var(--ink-3)]">Last checked: {checkedAt}</p>
      <div className="flex flex-wrap gap-2">
        {outdated && !native ? <Button size="sm" onClick={() => setConfirmReload(true)}>Reload</Button> : null}
        <Button size="sm" variant="outline" disabled={pending} onClick={checkNow}>Check for updates</Button>
        <Button size="sm" variant="ghost" onClick={copy}>{copyLabel}</Button>
      </div>
      <ConfirmModal
        open={confirmReload}
        onOpenChange={setConfirmReload}
        title="Reload TripCast?"
        description="Unsaved edits and uploads in progress may be lost."
        confirmLabel="Reload now"
        onConfirm={() => window.location.reload()}
      />
    </div>
  );
}

/** App and backend revisions at the bottom of Options. A failure here stays inside this card. */
export function AppVersionSection() {
  return (
    <section className="grid gap-3">
      <h3 className="font-[var(--font-mono)] text-[11px] font-semibold uppercase text-[var(--ink-3)]">App version</h3>
      <ErrorBoundary fallback={<p className="text-sm text-[var(--ink-3)]">Version information is unavailable.</p>}>
        <AppVersionDetails />
      </ErrorBoundary>
    </section>
  );
}
