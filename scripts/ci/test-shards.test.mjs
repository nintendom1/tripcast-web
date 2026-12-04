import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SHARDS, listTestFiles, shardFiles } from "./test-shards.mjs";

const files = listTestFiles();
const shards = shardFiles(files);

describe("CI test shards", () => {
  it("puts every test file in exactly one shard", () => {
    expect(files).toContain("scripts/ci/test-shards.test.mjs");
    expect(Object.values(shards).flat().sort()).toEqual(files);
  });

  it("has no empty shard and no repeated id", () => {
    expect(SHARDS.filter(({ id }) => shards[id].length === 0)).toEqual([]);
    expect(new Set(SHARDS.map(({ id }) => id)).size).toBe(SHARDS.length);
  });

  it("has no path that, as a vitest filter, would also run another file", () => {
    // vitest matches filters as substrings, so `a.test.ts` would also run `a.test.tsx`.
    expect(files.filter((file) => files.some((other) => other !== file && other.includes(file)))).toEqual([]);
  });

  it("matches the job list in the deploy workflow", () => {
    const workflow = readFileSync(".github/workflows/main.yml", "utf8");
    const jobs = [...workflow.matchAll(/- \{ id: ([a-z-]+), name: "([^"]+)" \}/g)].map(([, id, name]) => ({ name, id }));
    expect(jobs).toEqual(SHARDS.map(({ name, id }) => ({ name, id })));
  });

  it("sends a new folder to the catch-all above it", () => {
    const added = shardFiles(["src/features/map/new/a.test.ts", "src/features/new/a.test.ts", "src/new/a.test.ts"]);
    expect(added["map-other"]).toEqual(["src/features/map/new/a.test.ts"]);
    expect(added["other-features"]).toEqual(["src/features/new/a.test.ts"]);
    expect(added.core).toEqual(["src/new/a.test.ts"]);
  });
});
