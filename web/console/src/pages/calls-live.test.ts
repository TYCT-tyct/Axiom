import type { Schemas } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { mergeLiveCalls } from "./calls-live";

const call = (id: string, at: string) => ({ id, at }) as Schemas["Call"];
const ids = (calls: Schemas["Call"][]) => calls.map((c) => c.id);

describe("mergeLiveCalls", () => {
  const loaded = [call("b", "2026-11-30T10:00:02Z"), call("a", "2026-11-30T10:00:01Z")];

  it("puts new calls first and keeps one copy of those already loaded", () => {
    const polled = [call("c", "2026-11-30T10:00:03Z"), call("b", "2026-11-30T10:00:02Z")];
    expect(ids(mergeLiveCalls(loaded, polled).rows)).toEqual(["c", "b", "a"]);
  });

  it("leaves the loaded calls as they are when nothing is new", () => {
    expect(mergeLiveCalls(loaded, loaded).rows).toBe(loaded);
    expect(mergeLiveCalls(loaded, []).rows).toBe(loaded);
  });

  it("orders calls of one instant by id, as the list does", () => {
    const polled = [call("z", "2026-11-30T10:00:02Z")];
    expect(ids(mergeLiveCalls(loaded, polled).rows)).toEqual(["z", "b", "a"]);
  });

  it("says the loaded list has a gap when a full poll shares no call with it", () => {
    const full = Array.from({ length: 3 }, (_, i) => call(`n${i}`, `2026-11-30T10:01:0${i}Z`));
    expect(mergeLiveCalls(loaded, full, 3).gap).toBe(true);
    expect(mergeLiveCalls(loaded, full, 4).gap).toBe(false);
    expect(mergeLiveCalls([], full, 3).gap).toBe(false);
  });
});
