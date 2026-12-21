// Resolve a simulator by exact device name from `xcrun simctl list devices available -j`.

/** Flatten simctl's `devices` map into [{ name, udid, state, runtime }]. */
export function listSimulators(payload) {
  return Object.entries(payload?.devices ?? {}).flatMap(([runtime, devices]) =>
    (devices ?? []).map(device => ({
      name: device.name,
      udid: device.udid,
      state: device.state,
      runtime: runtime.replace(/^com\.apple\.CoreSimulator\.SimRuntime\./, ""),
    })),
  );
}

/** The one simulator whose name equals `name`; throws on none or several, listing candidates. */
export function resolveSimulator(simulators, name) {
  const matches = simulators.filter(sim => sim.name === name);
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    const names = [...new Set(simulators.map(sim => sim.name))].sort();
    throw new Error(`No available simulator named "${name}". Available names: ${names.join(", ") || "(none)"}.`);
  }
  const lines = matches.map(sim => `  ${sim.name} (${sim.runtime}, ${sim.state}): --target ${sim.udid}`);
  throw new Error(`Several simulators are named "${name}"; pass one with --target:\n${lines.join("\n")}`);
}
