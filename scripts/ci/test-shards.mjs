// Logical CI shards for the node vitest project.
//   node scripts/ci/test-shards.mjs --matrix      GitHub matrix JSON
//   node scripts/ci/test-shards.mjs --files <id>  that shard's test files, space-separated
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// `paths` are file path prefixes from the repo root. A `rest` shard is defined by exclusion: it takes whatever under
// its prefix no `paths` shard and no earlier `rest` shard took, so a new folder always lands somewhere.
export const SHARDS = [
  { id: "map-location", name: "Map: location", paths: ["src/features/map/TripMap.location."] },
  { id: "map-publishing", name: "Map: publishing and cloaking", paths: ["src/features/map/publishing/", "src/features/map/TripMap.publishing."] },
  { id: "map-trips", name: "Map: trips", paths: ["src/features/map/TripMap.trip."] },
  { id: "map-other", name: "Map: other", rest: "src/features/map/" },
  // Files directly under src/, not in a folder of it.
  { id: "app-shell", name: "App shell", paths: [/^src\/[^/]+$/] },
  { id: "options", name: "Options", paths: ["src/features/options/"] },
  { id: "trips", name: "Trips", paths: ["src/features/trips/"] },
  { id: "state-auth-journal", name: "State, auth, journal", paths: ["src/features/travelstate/", "src/features/auth/", "src/features/journal/"] },
  { id: "other-features", name: "Other features", rest: "src/features/" },
  { id: "core", name: "Core", rest: "" },
];

/** The files of each shard, by shard id. `files` are paths from the repo root with `/` separators. */
export function shardFiles(files, shards = SHARDS) {
  const matches = (file, pattern) => (typeof pattern === "string" ? file.startsWith(pattern) : pattern.test(file));
  const result = {};
  const claimed = new Set();
  for (const shard of shards.filter((s) => s.paths)) {
    result[shard.id] = files.filter((file) => shard.paths.some((pattern) => matches(file, pattern)));
    for (const file of result[shard.id]) claimed.add(file);
  }
  for (const shard of shards.filter((s) => !s.paths)) {
    result[shard.id] = files.filter((file) => !claimed.has(file) && file.startsWith(shard.rest));
    for (const file of result[shard.id]) claimed.add(file);
  }
  return result;
}

/** Every test file the node project runs (vitest's default include, minus the folders it excludes). */
export function listTestFiles(root = ROOT, dir = "") {
  return readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const file = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return [".git", ".claude", "node_modules"].includes(entry.name) ? [] : listTestFiles(root, file);
      return /\.(test|spec)\.[cm]?[jt]sx?$/.test(entry.name) ? [file] : [];
    })
    .sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, id] = process.argv.slice(2);
  const files = mode === "--files" ? shardFiles(listTestFiles())[id] : undefined;
  if (mode === "--matrix") {
    console.log(JSON.stringify(SHARDS.map(({ name, id: shardId }) => ({ name, id: shardId }))));
  } else if (files?.length) {
    console.log(files.join(" "));
  } else {
    console.error("usage: test-shards.mjs --matrix | --files <shard id with at least one test file>");
    process.exitCode = 1;
  }
}
