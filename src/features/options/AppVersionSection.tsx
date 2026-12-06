import { useConvex } from "convex/react";
import { useEffect, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Capacitor } from "@capacitor/core";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { tripcastApi, type AppVersionStatus } from "../../convex/tripcastApi";
import { cn } from "@/lib/utils";

const COOLDOWN_MS = 60 * 60 * 1000;
// An offline Convex client keeps a query waiting instead of rejecting it.
const TIMEOUT_MS = 10_000;
const FULL_SHA = /^[0-9a-f]{40}$/;

// 100 commits is about 180 KB gzipped (50 is about 90 KB), fetched at most once per cooldown
// while Options is open, and only when the commits differ. An older build reads as "Dev".
// GitHub allows 60 unauthenticated calls an hour per IP.
const HISTORY_URL = "https://api.github.com/repos/nintendom1/tripcast-web/commits?per_page=100&sha=";

type NativeState = "current" | "outdated" | "dev";
/** The last successful check, and the build that made it. `native` is where an app build sits in production's history. */
type Check = { checkedAt: number; build: string; status: AppVersionStatus; native?: NativeState };
type Client = ReturnType<typeof useConvex>;

// `typeof`: the test runner does not load vite.config.ts, so the constant is absent there.
const buildCommit = () => (typeof __APP_COMMIT__ === "string" ? __APP_COMMIT__ : "dev");
const buildTree = () => (typeof __APP_TREE__ === "string" ? __APP_TREE__ : "");
const buildDirty = () => typeof __APP_DIRTY__ === "boolean" && __APP_DIRTY__;
// A clean and a dirty build of one commit must not share a cached check.
const buildId = () => (buildDirty() ? `${buildCommit()}-dirty` : buildCommit());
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
  if (!check || check.build !== buildId()) return false;
  const age = Date.now() - check.checkedAt;
  return age >= 0 && age < COOLDOWN_MS;
}

/** Finds this build's file contents in production's history; `null` when GitHub cannot answer. */
async function findInHistory(production: string): Promise<NativeState | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${HISTORY_URL}${production}`, { signal: abort.signal });
    if (!response.ok) return null;
    const history = (await response.json()) as { commit: { tree: { sha: string } } }[];
    const index = history.findIndex((entry) => entry.commit.tree.sha === buildTree());
    return index === 0 ? "current" : index > 0 ? "outdated" : "dev";
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Only a clean app build of another commit needs GitHub: the web is behind whenever it differs. */
async function nativeState(status: AppVersionStatus): Promise<Pick<Check, "native">> {
  const production = status.registered?.frontendCommit;
  if (!Capacitor.isNativePlatform() || buildDirty() || !buildTree()) return {};
  if (!production || !FULL_SHA.test(production) || production === buildCommit()) return {};
  const found = await findInHistory(production);
  if (found) return { native: found };
  // Keep the previous answer, but only if it was about this build and this production commit.
  const last = readCheck();
  const same = last?.build === buildId() && last.status.registered?.frontendCommit === production;
  return same && last.native ? { native: last.native } : {};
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
    .then(async (status) => {
      if (!isStatus(status)) throw new Error("unexpected version response");
      const check: Check = { checkedAt: Date.now(), build: buildId(), status, ...(await nativeState(status)) };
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

const CHIPS = {
  current: { label: "Up to date", className: "border-[var(--green-2)] text-[var(--green-2)]" },
  outdated: { label: "Update available", className: "border-[var(--amber-2)] text-[var(--amber-2)]" },
  dev: { label: "Dev", className: "border-[var(--line-soft)] text-[var(--ink-3)]" },
};

/** `stale`: a newer check is running, so this is the previous answer. */
export function UpdateChip({ state, stale }: { state: keyof typeof CHIPS; stale: boolean }) {
  const { label, className } = CHIPS[state];
  return (
    <Badge variant="outline" className={cn("rounded-full px-2 py-0 text-[11px]", className, stale && "opacity-50")}>
      {label}
    </Badge>
  );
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
  const verifiable = check?.build === buildId() && !!production && FULL_SHA.test(production);
  const differs = build !== "dev" && verifiable && production !== build;
  const native = Capacitor.isNativePlatform();
  // A failed check keeps the chip from the last good answer.
  let chip: keyof typeof CHIPS | null = null;
  if (build !== "dev" && verifiable) {
    if (!native) chip = differs ? "outdated" : "current";
    else if (buildDirty()) chip = "dev";
    else chip = differs ? (check.native ?? null) : "current";
  }
  const outdated = chip === "outdated";
  const version = registered ? `Latest release: Tripcast v${registered.version}` : check ? "Not yet versioned" : "Version unknown";

  let statusText: string | null = null;
  if (build === "dev") statusText = "Development build";
  else if (outdated) statusText = native ? "Update the app from TestFlight/Xcode" : null;
  else if (pending) statusText = "Checking…";
  else if (!failed) statusText = !check ? "Not checked" : chip ? null : "Unable to verify";

  const rows = [
    ["This build", build],
    ["Production frontend", production],
    ["Backend", check?.status.runningBackendCommit],
  ] as const;
  const checkedAt = check ? new Date(check.checkedAt).toLocaleString() : "never";

  function copy() {
    const text = [
      version,
      ...(chip ? [`Status: ${CHIPS[chip].label}`] : []),
      ...rows.map(([label, sha]) => `${label}: ${sha ?? "unknown"}`),
      `Last checked: ${checkedAt}`,
    ].join("\n");
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => setCopyLabel("Copied"), () => setCopyLabel("Copy failed"));
  }

  return (
    <div className="grid gap-3 rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] p-4 text-sm text-[var(--ink-2)] shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-base font-medium text-[var(--ink-1)]">{version}</p>
        {chip ? <UpdateChip state={chip} stale={pending} /> : null}
      </div>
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
