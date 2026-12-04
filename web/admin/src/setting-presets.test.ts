import { describe, expect, it } from "vitest";
import {
  factsOf,
  hasSentence,
  levelOf,
  offeredLevels,
  type PresetId,
  presetIds,
  presets,
  recommendedOf,
  sameValue,
} from "./setting-presets";
import { settingsRegistry } from "./settings-registry";

// Every row a group sets is a registered setting, and its levels give one value for each.
it.each(presetIds)("%s: its rows are registered and each level fills every row", (id) => {
  const { keys, names, loose, strict } = presets[id];
  expect(keys.every((key) => key in settingsRegistry)).toBe(true);
  expect([names.length, loose.length, strict.length]).toEqual([keys.length, keys.length, keys.length]);
  expect(loose).not.toEqual(strict);
});

describe("recommendedOf", () => {
  const keys = presets.gatewayHold.keys;
  it.each([
    { name: "every row has a default", defaults: { [keys[0]]: "4096", [keys[1]]: "30" }, expected: ["4096", "30"] },
    { name: "one row has none", defaults: { [keys[0]]: "4096" }, expected: undefined },
    { name: "one default is empty", defaults: { [keys[0]]: "4096", [keys[1]]: "" }, expected: undefined },
    { name: "the API gives none", defaults: {}, expected: undefined },
  ])("$name", ({ defaults, expected }) => {
    expect(recommendedOf("gatewayHold", defaults)).toEqual(expected);
  });
});

it.each([
  { a: "10", b: "10.0", same: true },
  { a: "10", b: "11", same: false },
  { a: "", b: "0", same: false },
  { a: true, b: true, same: true },
  { a: true, b: false, same: false },
])("sameValue($a, $b) is $same", ({ a, b, same }) => {
  expect(sameValue(a, b)).toBe(same);
});

describe("levelOf", () => {
  const recommended = ["4096", "30"];
  const offered = ["loose", "recommended", "strict"] as const;
  it.each([
    { name: "the design's 宽松", values: ["16384", "60"], custom: false, level: "loose" },
    { name: "a typed number equal to 严格", values: ["1024.0", "10"], custom: false, level: "strict" },
    { name: "the API's 推荐", values: ["4096", "30"], custom: false, level: "recommended" },
    { name: "a mix of levels", values: ["4096", "60"], custom: false, level: "custom" },
    { name: "a level the person left for 自定义", values: ["4096", "30"], custom: true, level: "custom" },
  ])("$name", ({ values, custom, level }) => {
    expect(levelOf("gatewayHold", values, recommended, custom, offered)).toBe(level);
  });

  it("is never 推荐 where there is none", () => {
    expect(levelOf("gatewayHold", ["4096", "30"], undefined, false, ["loose", "strict"])).toBe("custom");
  });

  // 严格 was left out of the choices, so the rows that equal it stand at 自定义, as the control shows them.
  it("is never a level that is not offered", () => {
    expect(levelOf("gatewayHold", ["1024", "10"], ["2000", "2"], false, ["loose", "recommended"])).toBe("custom");
    expect(levelOf("gatewayHold", ["1024", "10"], ["2000", "2"], false, ["loose", "recommended", "strict"])).toBe(
      "strict",
    );
  });
});

describe("offeredLevels", () => {
  const all = () => true;
  it("offers 推荐 only when the API gave one", () => {
    expect(offeredLevels("gatewayHold", undefined, all)).toEqual(["loose", "strict"]);
    expect(offeredLevels("gatewayHold", ["4096", "30"], all)).toEqual(["loose", "recommended", "strict"]);
  });

  it("leaves out a level a row refuses", () => {
    const refuses = (_: unknown, value: unknown) => value !== "16384";
    expect(offeredLevels("gatewayHold", ["4096", "30"], refuses)).toEqual(["recommended", "strict"]);
  });

  // The agent's limits default to their ceilings, so a 宽松 below the default would be tighter than 推荐.
  it("leaves out a level that is on the wrong side of 推荐", () => {
    expect(offeredLevels("agentExecution", ["600", "30", "300", "60"], all)).toEqual(["recommended", "strict"]);
    expect(offeredLevels("agentExecution", ["10", "1", "10", "3"], all)).toEqual(["loose", "recommended"]);
  });
});

// The reserve and the quality checks have no sentence: none short enough is true of what the code does with them.
it.each(presetIds)("%s: says something under its levels unless it is the reserve or the quality checks", (id) => {
  expect(hasSentence(id)).toBe(id !== "gatewayHold" && id !== "gatewayProbe");
});

describe("factsOf", () => {
  const t = ((key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(",")}` : key) as never;
  it("names each row's value", () => {
    expect(factsOf("gatewayHold" satisfies PresetId, ["4096", "30"], t)).toEqual({ tokens: "4096", overshoot: "30" });
  });

  it.each([
    { window: "120", said: "2 unit.hour" },
    { window: "45", said: "45 unit.minute" },
  ])("reads a window of $window minutes as $said", ({ window, said }) => {
    expect(factsOf("spendDetection", [window, "72", "10", "50", "100"], t).window).toBe(said);
  });
});
