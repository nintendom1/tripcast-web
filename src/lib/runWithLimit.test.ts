import { describe, expect, it } from "vitest";

import { runWithLimit } from "./runWithLimit";

describe("runWithLimit", () => {
  it("keeps the order of the items and never exceeds the limit", async () => {
    let running = 0;
    let peak = 0;
    const results = await runWithLimit(2, [30, 5, 10, 1, 1], async (ms) => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, ms));
      running -= 1;
      return `done ${ms}`;
    });

    expect(results).toEqual(["done 30", "done 5", "done 10", "done 1", "done 1"]);
    expect(peak).toBe(2);
  });

  it("rejects with the first failure and starts nothing more", async () => {
    const started: number[] = [];
    const run = runWithLimit(1, [1, 2, 3], async (item) => {
      started.push(item);
      if (item === 2) throw new Error("boom");
      return item;
    });

    await expect(run).rejects.toThrow("boom");
    expect(started).toEqual([1, 2]);
  });
});
