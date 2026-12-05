import { formatActiveUiContextForSummary } from "./activeUiContext";
import type { UsageLedger, UsageLedgerBucket } from "../lib/usageWarning";

const LS_ENABLED = "tripcast.debug.enabled";
const LS_LOG_KEY = "tripcast.debug.logs";
const LS_PRESET_KEY = "tripcast.debug.preset";
const LS_OVERRIDES_KEY = "tripcast.debug.category-overrides";
const LS_LOCATION_REDACT_KEY = "tripcast.debug.redact-location";
const LS_CONSOLE_MIRROR_KEY = "tripcast.debug.console-mirror";
const LS_CENTERING_CALIBRATION_KEY = "tripcast.debug.centering-calibration";
const MAX_ENTRIES = 1500;
const DROP_BATCH = 100;
const MAX_BYTES = 256 * 1024;
const MAX_LLM_SUMMARY_BYTES = 64 * 1024;

const SESSION_ID = crypto.randomUUID().slice(0, 8);
const SESSION_START = performance.now();
const SESSION_VIEWPORT = typeof window !== "undefined"
  ? { w: window.innerWidth, h: window.innerHeight }
  : { w: 0, h: 0 };

export type DebugLevel = "debug" | "info" | "warn" | "error";

export type DebugCategory =
  | "error" | "ui" | "route" | "auth" | "mutation" | "query"
  | "map" | "interaction" | "form" | "audio" | "state"
  | "funds" | "performance" | "debug" | "gps";

export type DebugPreset = "minimal" | "normal" | "verbose" | "interaction-trace" | "gps-trace";

export interface DebugEntry {
  ts: string;
  elapsed: number;
  sid: string;
  level: DebugLevel;
  category: DebugCategory;
  src: string;
  action: string;
  route?: string;
  details?: Record<string, unknown>;
  state?: Record<string, unknown>;
}

type TripcastConsoleApi = {
  addLog?: (message: string) => boolean;
  enableLogs?: () => true;
  disableLogs?: () => true;
  enableConsoleLogs?: () => true;
  disableConsoleLogs?: () => true;
  [key: string]: unknown;
};

declare global {
  interface Window {
    tripcast?: TripcastConsoleApi;
    tripcastDebugLaunchSwitch?: unknown;
  }
}

const PRESET_CATEGORIES: Record<DebugPreset, Set<DebugCategory>> = {
  minimal: new Set(["error"]),
  normal: new Set(["error", "auth", "ui", "route", "map", "form", "mutation", "funds", "query"]),
  verbose: new Set([
    "error", "auth", "ui", "route", "map", "form", "mutation", "funds", "query",
    "state", "audio", "performance", "debug",
  ]),
  "interaction-trace": new Set([
    "error", "auth", "ui", "route", "map", "form", "mutation", "funds", "query",
    "state", "audio", "performance", "debug", "interaction",
  ]),
  "gps-trace": new Set(["error", "gps"]),
};

// Component name → relative file path registry for LLM summary
const componentRegistry = new Map<string, string>();

export function registerComponent(name: string, filePath: string): void {
  if (!componentRegistry.has(name)) {
    componentRegistry.set(name, filePath);
  }
}

// ---------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------

// Secrets are always redacted — this regex is not user-configurable.
const REDACT_KEYS = /token|secret|password|auth|apikey|api_key|email|phone|bearer|invite|reset|connect/i;
const LOCATION_KEYS = /^(lat|lon|lngLat|coords|location|position)$/i;
const MAX_STR = 200;
const MAX_DEPTH = 4;
const MAX_ARR = 10;

function redact(value: unknown, depth = 0, redactLocation = false): unknown {
  if (depth > MAX_DEPTH) return "[…]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return value.length > MAX_STR ? value.slice(0, MAX_STR) + "…" : value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const truncated = value.slice(0, MAX_ARR);
    return truncated.map((v) => redact(v, depth + 1, redactLocation));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (REDACT_KEYS.test(k)) {
      out[k] = "[redacted]";
    } else if (redactLocation && LOCATION_KEYS.test(k)) {
      out[k] = "[location-redacted]";
    } else {
      out[k] = redact(v, depth + 1, redactLocation);
    }
  }
  return out;
}

function currentRoute(): string {
  const params = new URLSearchParams(window.location.search);
  const parts: string[] = [];
  params.forEach((v, k) => {
    if (!REDACT_KEYS.test(k)) parts.push(`${k}=${v}`);
  });
  return parts.length ? `?${parts.join("&")}` : "/";
}

// ---------------------------------------------------------------------------
// In-memory log buffer
// ---------------------------------------------------------------------------

let buffer: DebugEntry[] = [];
let loaded = false;

function loadFromStorage(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = localStorage.getItem(LS_LOG_KEY);
    if (raw) buffer = JSON.parse(raw) as DebugEntry[];
  } catch {
    buffer = [];
  }
}

function persist(): void {
  try {
    let json = JSON.stringify(buffer);
    while (new TextEncoder().encode(json).byteLength > MAX_BYTES && buffer.length > 0) {
      buffer.splice(0, DROP_BATCH);
      json = JSON.stringify(buffer);
    }
    localStorage.setItem(LS_LOG_KEY, json);
  } catch {
    buffer.splice(0, Math.floor(buffer.length / 2));
    try { localStorage.setItem(LS_LOG_KEY, JSON.stringify(buffer)); } catch { /* give up */ }
  }
}

// ---------------------------------------------------------------------------
// Subscriber registry
// ---------------------------------------------------------------------------

const subscribers = new Set<() => void>();

function notifySubscribers(): void {
  subscribers.forEach((fn) => fn());
}

export function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

// ---------------------------------------------------------------------------
// Enabled / preset / category
// ---------------------------------------------------------------------------

export function isEnabled(): boolean {
  return localStorage.getItem(LS_ENABLED) === "true";
}

export function setEnabled(on: boolean): void {
  localStorage.setItem(LS_ENABLED, on ? "true" : "false");
  // A `suppressed` count must never carry into a later session of logging.
  alwaysOnState.clear();
  notifySubscribers();
}

export function getPreset(): DebugPreset {
  const stored = localStorage.getItem(LS_PRESET_KEY);
  if (
    stored === "minimal" ||
    stored === "normal" ||
    stored === "verbose" ||
    stored === "interaction-trace" ||
    stored === "gps-trace"
  ) {
    return stored;
  }
  return "normal";
}

export function setPreset(p: DebugPreset): void {
  localStorage.setItem(LS_PRESET_KEY, p);
  notifySubscribers();
}

export function getCategoryOverrides(): Partial<Record<DebugCategory, boolean>> {
  try {
    const raw = localStorage.getItem(LS_OVERRIDES_KEY);
    if (raw) return JSON.parse(raw) as Partial<Record<DebugCategory, boolean>>;
  } catch { /* ignore */ }
  return {};
}

export function setCategoryOverride(cat: DebugCategory, enabled: boolean): void {
  const overrides = getCategoryOverrides();
  overrides[cat] = enabled;
  localStorage.setItem(LS_OVERRIDES_KEY, JSON.stringify(overrides));
  notifySubscribers();
}

export function clearCategoryOverride(cat: DebugCategory): void {
  const overrides = getCategoryOverrides();
  delete overrides[cat];
  localStorage.setItem(LS_OVERRIDES_KEY, JSON.stringify(overrides));
  notifySubscribers();
}

export function isCategoryEnabled(cat: DebugCategory): boolean {
  // "error" is always on — never filterable
  if (cat === "error") return true;
  // GPS Trace is intentionally a fixed filter so category overrides cannot
  // accidentally add unrelated app activity to a long-running trace.
  if (getPreset() === "gps-trace") return cat === "gps";
  const overrides = getCategoryOverrides();
  if (cat in overrides) return overrides[cat] === true;
  return PRESET_CATEGORIES[getPreset()].has(cat);
}

// ---------------------------------------------------------------------------
// Location redaction (user setting — only applies to exports/copies)
// ---------------------------------------------------------------------------

export function getLocationRedact(): boolean {
  return localStorage.getItem(LS_LOCATION_REDACT_KEY) === "true";
}

export function setLocationRedact(on: boolean): void {
  localStorage.setItem(LS_LOCATION_REDACT_KEY, on ? "true" : "false");
  notifySubscribers();
}

export function getConsoleMirror(): boolean {
  return localStorage.getItem(LS_CONSOLE_MIRROR_KEY) !== "false";
}

export function setConsoleMirror(on: boolean): void {
  localStorage.setItem(LS_CONSOLE_MIRROR_KEY, on ? "true" : "false");
  notifySubscribers();
}

// ---------------------------------------------------------------------------
// Map centering calibration (dev setting): keeps map sheets open and filters
// drag jitter so the developer can teach pin centering by dragging. Off by
// default — normal sheet-dismiss behavior is preserved.
// ---------------------------------------------------------------------------

export function getCenteringCalibration(): boolean {
  return localStorage.getItem(LS_CENTERING_CALIBRATION_KEY) === "true";
}

export function setCenteringCalibration(on: boolean): void {
  localStorage.setItem(LS_CENTERING_CALIBRATION_KEY, on ? "true" : "false");
  notifySubscribers();
}

// ---------------------------------------------------------------------------
// Core log function
// ---------------------------------------------------------------------------

function mirrorToConsole(entry: DebugEntry): void {
  if (!getConsoleMirror()) return;

  const method = console[entry.level] ?? console.log;
  method(`[Tripcast] ${entry.category} ${entry.src} · ${entry.action}`, entry);
}

function createEntry(
  level: DebugLevel,
  src: string,
  action: string,
  category: DebugCategory,
  details?: Record<string, unknown>,
  state?: Record<string, unknown>,
): DebugEntry {
  return {
    ts: new Date().toISOString(),
    elapsed: Math.round(performance.now() - SESSION_START),
    sid: SESSION_ID,
    level,
    category,
    src,
    action,
    route: currentRoute(),
    details: details ? (redact(details) as Record<string, unknown>) : undefined,
    state: state ? (redact(state) as Record<string, unknown>) : undefined,
  };
}

function appendEntry(entry: DebugEntry): void {
  loadFromStorage();
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) buffer.splice(0, buffer.length - MAX_ENTRIES);
  mirrorToConsole(entry);
  persist();
  notifySubscribers();
}

// With Debug Logging off, only crash-type errors (error/error with one of these action prefixes) are recorded,
// limited to one per src + action + discriminator per window. The discriminator is `details.title` (a
// FeatureBoundary's), else the start of `details.message`/`details.reason`, so two different errors are both kept.
const ALWAYS_ON_ACTION_PREFIXES = ["react:", "global:"];
const ALWAYS_ON_WINDOW_MS = 30_000;
const ALWAYS_ON_MAX_KEYS = 200;
const ALWAYS_ON_DISCRIMINATOR_CHARS = 80;
const alwaysOnState = new Map<string, { lastAt: number; suppressed: number }>();

export function log(
  level: DebugLevel,
  src: string,
  action: string,
  category: DebugCategory,
  details?: Record<string, unknown>,
  state?: Record<string, unknown>,
): void {
  // Crash-type errors are recorded even with Debug Logging off.
  const alwaysRecord = level === "error" && category === "error"
    && ALWAYS_ON_ACTION_PREFIXES.some((prefix) => action.startsWith(prefix));
  const enabled = isEnabled();
  if (!alwaysRecord && !enabled) return;
  if (!isCategoryEnabled(category)) return;
  // In "normal" preset, query category only logs errors
  if (category === "query" && getPreset() === "normal" && level !== "error") return;

  if (!enabled) {
    const discriminator = [details?.title, details?.message, details?.reason].find((v) => typeof v === "string");
    const key = `${src}\u0000${action}\u0000${typeof discriminator === "string" ? discriminator.slice(0, ALWAYS_ON_DISCRIMINATOR_CHARS) : ""}`;
    const now = Date.now();
    const seen = alwaysOnState.get(key);
    if (seen && now - seen.lastAt < ALWAYS_ON_WINDOW_MS) {
      seen.suppressed += 1;
      return;
    }
    if (alwaysOnState.size > ALWAYS_ON_MAX_KEYS) alwaysOnState.clear();
    alwaysOnState.set(key, { lastAt: now, suppressed: 0 });
    if (seen && seen.suppressed > 0) details = { ...details, suppressed: seen.suppressed };
  }

  appendEntry(createEntry(level, src, action, category, details, state));
}

export function logNote(text: string): boolean {
  if (!isEnabled()) return false;
  if (typeof text !== "string") return false;

  appendEntry(createEntry("info", "user", "user:note", "debug", { note: text.slice(0, 500) }));
  return true;
}

function enableLogs(): true {
  setEnabled(true);
  return true;
}

function disableLogs(): true {
  setEnabled(false);
  return true;
}

function enableConsoleLogs(): true {
  setConsoleMirror(true);
  return true;
}

function disableConsoleLogs(): true {
  setConsoleMirror(false);
  return true;
}

function installTripcastConsoleApi(): void {
  if (typeof window === "undefined") return;
  const tripcast = window.tripcast ?? {};
  tripcast.addLog = logNote;
  tripcast.enableLogs = enableLogs;
  tripcast.disableLogs = disableLogs;
  tripcast.enableConsoleLogs = enableConsoleLogs;
  tripcast.disableConsoleLogs = disableConsoleLogs;
  window.tripcast = tripcast;
}

installTripcastConsoleApi();

export function logMapError(
  action: string,
  details?: Record<string, unknown>,
  state?: Record<string, unknown>,
): void {
  log("error", "MapLibre", action, "error", details, state);
}

export function logMapEvent(
  action: string,
  details?: Record<string, unknown>,
  state?: Record<string, unknown>,
): void {
  log("info", "MapLibre", action, "map", details, state);
}

export function getLogs(): DebugEntry[] {
  loadFromStorage();
  return [...buffer];
}

export function clearLogs(): void {
  buffer = [];
  alwaysOnState.clear();
  localStorage.removeItem(LS_LOG_KEY);
  notifySubscribers();
}

export function getSessionId(): string {
  return SESSION_ID;
}

// ---------------------------------------------------------------------------
// LLM / Debug summary builder
// ---------------------------------------------------------------------------

/**
 * One-paragraph digest of the last 24 hours of the phone's hourly upload counters, plus its
 * usage estimate for the month (totals only).
 */
export function formatUsageCounterDigest(ledger: UsageLedger | null, nowMs: number): string {
  if (ledger === null) return "Hourly counters: not available.";
  const { buckets, estimate } = ledger;
  const estimateText = ` Usage estimate ${estimate.monthKey} (UTC): ${estimate.uploads} uploads, `
    + (estimate.limitBytes === null
      ? "no usage guard."
      : `${Math.round(estimate.bytes / 1e6)} MB of ${Math.round(estimate.limitBytes / 1e6)} MB${estimate.paused ? ", uploads paused" : ""}.`);
  const hourMs = 60 * 60 * 1000;
  const startMs = nowMs - 24 * hourMs;
  const recent = buckets.filter((bucket) => bucket.hourStart + hourMs > startMs && bucket.hourStart <= nowMs);
  if (recent.length === 0) return `Hourly counters, last 24 h: no hours recorded.${estimateText}`;
  const sum = (read: (bucket: UsageLedgerBucket) => number) => recent.reduce((total, bucket) => total + read(bucket), 0);
  const oldest = Math.min(...buckets.map((bucket) => bucket.hourStart));
  const coverage = oldest > startMs ? ` (counters start ${new Date(oldest).toISOString()})` : "";
  const modes = (["precise", "power-saving", "legacy"] as const)
    .map((mode) => `${mode} ${Math.round(sum((bucket) => bucket.secondsByMode[mode] ?? 0) / 60)} min`)
    .join(", ");
  return `Hourly counters, last 24 h${coverage}: ${recent.length} hours; ${sum((b) => b.uploads)} uploads, ${sum((b) => b.requests)} requests, `
    + `${sum((b) => b.samplesSent)} points sent, ${sum((b) => b.samplesAcked)} accepted, `
    + `${sum((b) => b.samplesSetAside)} set aside, ${sum((b) => b.samplesThinned)} thinned, ${sum((b) => b.retries)} retries; `
    + `failures network ${sum((b) => b.failures.network)}, server ${sum((b) => b.failures.server)}, `
    + `rate-limited ${sum((b) => b.failures.rateLimited)}, auth ${sum((b) => b.failures.auth)}, `
    + `rejected ${sum((b) => b.failures.rejected)}; `
    + `${Math.round(sum((b) => b.bytesSent) / 1024)} KB sent, ${Math.round(sum((b) => b.bytesReceived) / 1024)} KB received; `
    + `time ${modes}.${estimateText}`;
}

export function buildLlmSummary(usageCounterDigest?: string): string {
  loadFromStorage();
  const locationRedact = getLocationRedact();
  const entries = locationRedact
    ? buffer.map((e) => ({
        ...e,
        details: e.details ? (redact(e.details, 0, true) as Record<string, unknown>) : undefined,
        state: e.state ? (redact(e.state, 0, true) as Record<string, unknown>) : undefined,
      }))
    : buffer;

  if (getPreset() === "gps-trace") {
    return buildGpsLlmSummary(entries, usageCounterDigest);
  }

  const lines: string[] = [];

  lines.push("# TripCast Debug Session");
  lines.push(`Session: ${SESSION_ID}  |  Captured: ${entries.length} entries  |  Preset: ${getPreset()}  |  Viewport: ${SESSION_VIEWPORT.w}×${SESSION_VIEWPORT.h}  |  Generated: ${new Date().toISOString()}`);
  lines.push("");
  if (usageCounterDigest) lines.push("## Hourly Counters (this phone)", usageCounterDigest, "");

  // Component map
  if (componentRegistry.size > 0) {
    lines.push("## Component Map");
    lines.push("| Component | File |");
    lines.push("|-----------|------|");
    const seen = new Set<string>();
    for (const e of entries) {
      if (!seen.has(e.src)) {
        seen.add(e.src);
        const path = componentRegistry.get(e.src) ?? "(unknown)";
        lines.push(`| ${e.src} | \`${path}\` |`);
      }
    }
    lines.push("");
  }

  // Errors & warnings
  const problems = entries.filter((e) => e.level === "warn" || e.level === "error");
  if (problems.length > 0) {
    lines.push("## Errors & Warnings");
    for (const e of problems) {
      lines.push(`- **[${e.level.toUpperCase()}]** ${e.ts.slice(11, 23)} \`${e.src}\` [${e.category}] · ${e.action}${e.details ? " · " + JSON.stringify(e.details) : ""}`);
    }
    lines.push("");
  }

  lines.push(...formatActiveUiContextForSummary());

  // Timeline (last 100)
  lines.push("## Timeline");
  const timeline = entries.slice(-100);
  for (const e of timeline) {
    const detStr = e.details ? " · " + JSON.stringify(e.details) : "";
    lines.push(`${e.ts.slice(11, 23)} ${e.level.padEnd(5)} [${e.category.padEnd(12)}] ${e.src} · ${e.action}${detStr}`);
    if (e.state) {
      lines.push("  ↳ state: " + JSON.stringify(e.state));
    }
  }

  return lines.join("\n");
}

function compactEntryLine(entry: DebugEntry): string {
  const details = entry.details ? ` · ${JSON.stringify(entry.details)}` : "";
  const state = entry.state ? ` · state=${JSON.stringify(entry.state)}` : "";
  return `${entry.ts} ${entry.level.padEnd(5)} [${entry.category}] ${entry.src} · ${entry.action}${details}${state}`;
}

function largestGapMs(entries: DebugEntry[]): number | null {
  let largest: number | null = null;
  let previous: number | null = null;
  for (const entry of entries) {
    const current = Date.parse(entry.ts);
    if (!Number.isFinite(current)) continue;
    if (previous !== null) {
      largest = Math.max(largest ?? 0, current - previous);
    }
    previous = current;
  }
  return largest;
}

function stageBounds(entries: DebugEntry[], matcher: (entry: DebugEntry) => boolean): string {
  const matches = entries.filter(matcher);
  if (matches.length === 0) return "none";
  return `${matches[0].ts} → ${matches[matches.length - 1].ts} (${matches.length})`;
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function sliceUtf8(value: string, maxBytes: number, fromEnd = false): string {
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = fromEnd ? value.slice(value.length - mid) : value.slice(0, mid);
    if (utf8Bytes(candidate) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return fromEnd ? value.slice(value.length - low) : value.slice(0, low);
}

function capSummaryPreservingEnds(summary: string): string {
  if (utf8Bytes(summary) <= MAX_LLM_SUMMARY_BYTES) return summary;
  const marker = "\n\n[… middle omitted to keep this artifact under 64 KiB …]\n\n";
  const available = MAX_LLM_SUMMARY_BYTES - utf8Bytes(marker);
  const prefix = sliceUtf8(summary, Math.floor(available * 0.65));
  const suffix = sliceUtf8(summary, available - utf8Bytes(prefix), true);
  return prefix + marker + suffix;
}

function buildGpsLlmSummary(entries: DebugEntry[], usageCounterDigest?: string): string {
  const relevant = entries.filter(
    (entry) => entry.category === "gps" || entry.level === "warn" || entry.level === "error",
  );
  const counts = new Map<string, number>();
  for (const entry of relevant) {
    if (!entry.action.startsWith("gps:")) continue;
    counts.set(entry.action, (counts.get(entry.action) ?? 0) + 1);
  }

  // "callback:received" is logged only for handled fixes: the browser gate (LIVE off) logs
  // rejected ones only as a count in "callback:coalesced". Gaps here are handled-fix gaps.
  const callbacks = relevant.filter((entry) => entry.action.endsWith("callback:received"));
  const coalesced = relevant.filter((entry) => entry.action === "gps:browser:callback:coalesced");
  const sumDetail = (key: string) =>
    coalesced.reduce((sum, entry) => {
      const value = entry.details?.[key];
      return sum + (typeof value === "number" && Number.isFinite(value) ? value : 0);
    }, 0);
  const publishes = relevant.filter(
    (entry) => entry.action.includes("publish") && entry.action.endsWith(":ack"),
  );
  const problems = relevant.filter((entry) => entry.level === "warn" || entry.level === "error");
  const seen = new Set<string>();
  const timeline = relevant.filter((entry) => {
    const key = JSON.stringify(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const first = timeline.slice(0, 25);
  const firstKeys = new Set(first.map((entry) => JSON.stringify(entry)));
  const last = timeline.slice(-150).filter((entry) => !firstKeys.has(JSON.stringify(entry)));

  const lines = [
    "# TripCast GPS Delivery Trace",
    `Session: ${SESSION_ID}  |  Relevant: ${relevant.length} entries  |  Generated: ${new Date().toISOString()}`,
    "Privacy: GPS trace events contain delivery metadata only; coordinates, credentials, request payloads, and backend responses are excluded.",
    "",
    ...(usageCounterDigest ? ["## Hourly Counters (this phone)", usageCounterDigest, ""] : []),
    "## Counts by GPS Action",
    ...[...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([action, count]) => `- ${action}: ${count}`),
    "",
    "## Stage Bounds",
    `- Watcher: ${stageBounds(relevant, (entry) => entry.action.includes("watcher") || entry.action.includes("plugin:start") || entry.action.includes("plugin:stop"))}`,
    `- Callback: ${stageBounds(relevant, (entry) => entry.action.includes("callback"))}`,
    `- Publish: ${stageBounds(relevant, (entry) => entry.action.includes("publish"))}`,
    "",
    "## Browser Callbacks Coalesced (LIVE off)",
    coalesced.length
      ? `- Received ${sumDetail("received")}, rejected ${sumDetail("rejected")} over ${coalesced.length} report(s)`
      : "- No coalesced reports",
    "",
    "## Largest Observed Gaps",
    `- Handled-fix gaps (callback:received; rejected browser fixes are not logged): ${largestGapMs(callbacks) ?? "none"} ms`,
    `- Publish acknowledgements: ${largestGapMs(publishes) ?? "none"} ms`,
    "",
    "## Warnings & Errors",
    ...(problems.length ? problems.map((entry) => `- ${compactEntryLine(entry)}`) : ["- None"]),
    "",
    "## Timeline — First 25 Relevant Entries",
    ...first.map(compactEntryLine),
    "",
    "## Timeline — Last 150 Relevant Entries (Deduplicated)",
    ...last.map(compactEntryLine),
  ];

  return capSummaryPreservingEnds(lines.join("\n"));
}

// The iOS Debug build sets the enabled flag itself at launch; this only records that it did.
// Written directly so that `off` and presets without the "debug" category still show it.
const launchSwitch = typeof window !== "undefined" ? window.tripcastDebugLaunchSwitch : undefined;
if (launchSwitch === "on" || launchSwitch === "off") {
  appendEntry(createEntry("info", "debugLogger", "debug:launch-switch", "debug", { value: launchSwitch }));
}
