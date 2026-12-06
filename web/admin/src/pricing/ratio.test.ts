import { expect, it } from "vitest";
import { percentOfRatio, ratioOfPercent } from "./ratio";

// The policy's ratios move between the stored decimal and the typed percentage in the text, never through a float.
it.each([
  ["0.03", "3"],
  ["0.1", "10"],
  ["1", "100"],
  ["0.035", "3.5"],
  ["0.001", "0.1"],
  ["10", "1000"],
  ["0", "0"],
  ["0.123456789012345", "12.3456789012345"],
])("reads the ratio %s as %s%%, and back", (ratio, percent) => {
  expect(percentOfRatio(ratio)).toBe(percent);
  expect(ratioOfPercent(percent)).toBe(ratio);
});

it.each(["", "-1", "1000.1", "1001", "abc", "1.12345678901234", " 3 %"])("refuses %j as a percentage", (text) => {
  expect(ratioOfPercent(text)).toBeNull();
});
