import { expect, it } from "vitest";
import { parsePath, relativePath } from "./path-data.ts";

it.each([
  ["a polygon", "M1.5 2L3 4.5L-2.5 4.5Z", "M1.5 2l1.5 2.5-5.5 0z"],
  ["a bare line", "M10 20L10.1 19.8", "M10 20l.1-.2"],
  ["subpaths after a close", "M0 0L1 0L1 1ZM5 5L6 5Z", "M0 0l1 0 0 1zm5 5l1 0z"],
  ["a subpath that is left open", "M0 0L1 1M3 3L4 4", "M0 0l1 1m2 2l1 1"],
])("writes %s as steps through the same points", (_, absolute, relative) => {
  expect(relativePath(absolute)).toBe(relative);
  expect(parsePath(relative)).toEqual(parsePath(absolute));
});

it("refuses a command it does not read", () => {
  expect(() => parsePath("M0 0C1 1 2 2 3 3")).toThrow("not handled");
});
