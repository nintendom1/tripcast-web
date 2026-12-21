// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseDeviceList, resolveTargetUdid } from "./ios-logs.mjs";
import { listSimulators, resolveSimulator } from "./ios-sim.mjs";

const CORE_ID = "AAAAAAAA-1111-2222-3333-BBBBBBBBBBBB";
const UDID = "00000000-000000000000001E";
const devices = parseDeviceList({ result: { devices: [{ identifier: CORE_ID, hardwareProperties: { udid: UDID } }] } });

describe("ios-run --target resolution", () => {
  it("turns either id form into the hardware UDID", () => {
    expect(resolveTargetUdid(devices, CORE_ID)).toBe(UDID);
    expect(resolveTargetUdid(devices, CORE_ID.toLowerCase())).toBe(UDID);
    expect(resolveTargetUdid(devices, UDID)).toBe(UDID);
  });

  it("passes an unknown target through", () => {
    expect(resolveTargetUdid(devices, "something-else")).toBe("something-else");
  });

  it("fails early when the matched device has no UDID", () => {
    const noUdid = parseDeviceList({ result: { devices: [{ identifier: CORE_ID }] } });
    expect(() => resolveTargetUdid(noUdid, CORE_ID)).toThrow(/hardware UDID/);
  });
});

describe("ios-run --sim resolution", () => {
  const payload = {
    devices: {
      "com.apple.CoreSimulator.SimRuntime.iOS-27-3": [
        { name: "iPhone Duo", udid: "SIM-DUO-1", state: "Shutdown" },
        { name: "iPhone 17", udid: "SIM-17", state: "Booted" },
      ],
      "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [{ name: "iPhone 17", udid: "SIM-17-OLD", state: "Shutdown" }],
    },
  };
  const sims = listSimulators(payload);

  it("flattens runtimes into one list", () => {
    expect(sims).toHaveLength(3);
    expect(sims[0]).toMatchObject({ name: "iPhone Duo", runtime: "iOS-27-3" });
  });

  it("resolves a single exact match", () => {
    expect(resolveSimulator(sims, "iPhone Duo").udid).toBe("SIM-DUO-1");
  });

  it("refuses a missing name and lists the available names", () => {
    expect(() => resolveSimulator(sims, "iPhone")).toThrow(/No available simulator named "iPhone".*iPhone 17/);
  });

  it("refuses an ambiguous name and lists each candidate", () => {
    expect(() => resolveSimulator(sims, "iPhone 17")).toThrow(/Several.*SIM-17.*SIM-17-OLD/s);
  });

  it("handles an empty payload", () => {
    expect(() => resolveSimulator(listSimulators({}), "iPhone Duo")).toThrow(/\(none\)/);
  });
});
