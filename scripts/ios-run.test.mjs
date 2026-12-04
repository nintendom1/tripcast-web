// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseDeviceList, resolveTargetUdid } from "./ios-logs.mjs";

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
