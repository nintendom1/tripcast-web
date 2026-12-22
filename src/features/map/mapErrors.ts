function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function getNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function mapLibreErrorDetails(event: unknown) {
  const eventRecord = asRecord(event);
  const error = asRecord(eventRecord?.error) ?? eventRecord;
  const response = asRecord(error?.response);
  const request = asRecord(error?.request);
  const resource = asRecord(error?.resource);
  const status =
    getNumber(error?.status) ??
    getNumber(error?.statusCode) ??
    getNumber(response?.status);
  const url =
    getString(error?.url) ??
    getString(request?.url) ??
    getString(resource?.url) ??
    getString(response?.url);

  return {
    message: getString(error?.message),
    status,
    url,
    component: getString(error?.component),
  };
}

export function mapResourceKind(url?: string, component?: string): "style" | "tilejson" | "tile" | "asset" | "unknown" {
  if (component === "style") return "style";
  if (!url) return "unknown";
  try {
    const path = new URL(url, window.location.origin).pathname;
    if (path.includes("/map/style")) return "style";
    if (path.includes("/map/tilejson/")) return "tilejson";
    if (path.includes("/map/tile/")) return "tile";
    if (path.includes("/map/asset/")) return "asset";
  } catch {
    return "unknown";
  }
  return "unknown";
}

export function createMapFailureStats() {
  return {
    counts: {} as Record<string, number>,
    sampleKeys: new Set<string>(),
    samples: [] as Array<{
      status?: number;
      url?: string;
      kind: string;
      message?: string;
    }>,
    total: 0,
  };
}
