import type { TFunction } from "i18next";
import { createContext } from "react";
import type { SettingValue } from "./settings-drafts";
import type { SettingKey } from "./settings-registry";

// The settings that come in groups (adPre in admin_set2.js): a few numbers that together decide one thing are set by a
// level first — 宽松, 推荐 or 严格 — and the numbers are then tuned one by one. A level is only a way to fill the rows:
// what it fills is a draft like any typed value, so what is submitted is always the numbers, and what is stored stays
// the backend's data.
//
// 推荐 is not a table here. It is what the API says applies where nothing is set (its `defaults`), read by the page; a
// group whose values the API gives no default for has no 推荐 and is not given one. 宽松 and 严格 are the design's, in the
// rows' own units, and a level the rows would refuse (a value above the ceiling the node reports) is not offered.
// A row in money is kept out of its group: its amount in this site's currency is not the design's amount.

export const presetIds = [
  "sessionKeep",
  "sessionTry",
  "registrationBot",
  "accountLimits",
  "gatewayHold",
  "gatewayProbe",
  "spendDetection",
  "agentExecution",
  "agentEnvelope",
] as const;
export type PresetId = (typeof presetIds)[number];

const levelIds = ["loose", "recommended", "strict"] as const;
export type LevelId = (typeof levelIds)[number];
export type Level = LevelId | "custom";

type Preset = {
  // The rows the group sets, and for each the name its value has in the sentence that reads the group back.
  keys: readonly SettingKey[];
  names: readonly string[];
  loose: readonly SettingValue[];
  strict: readonly SettingValue[];
  // False where no sentence short enough to read is also true of what the code does with the values (the reserve and the
  // quality checks): the group then shows its rows with their labels and units, and says nothing under its levels.
  said?: false;
};

export const presets = {
  sessionKeep: {
    keys: ["session.consoleIdle", "session.consoleMax", "session.adminIdle", "session.adminMax"],
    names: ["consoleIdle", "consoleMax", "adminIdle", "adminMax"],
    loose: ["30", "90", "120", "24"],
    strict: ["3", "7", "15", "4"],
  },
  sessionTry: {
    keys: ["session.ipBurst", "session.ipPerMinute", "session.emailFail", "session.codeFail", "session.challenge"],
    names: ["burst", "perMinute", "emailFail", "codeFail", "challenge"],
    loose: ["50", "20", "15", "10", "8"],
    strict: ["10", "5", "5", "3", "3"],
  },
  registrationBot: {
    keys: ["registration.humanCheck", "registration.bits", "registration.burst", "registration.perHour"],
    names: ["humanCheck", "bits", "burst", "perHour"],
    loose: [false, "16", "50", "500"],
    strict: [true, "20", "5", "50"],
  },
  // The design's group also sets how many keys a new account may make on its first day; the contract has that limit
  // only as an amount of money, which stays a row of its own.
  accountLimits: {
    keys: ["limits.maxKeys", "limits.perHour", "limits.maxWorkspaces"],
    names: ["maxKeys", "perHour", "maxWorkspaces"],
    loose: ["500", "50", "20"],
    strict: ["50", "5", "3"],
  },
  gatewayHold: {
    keys: ["gateway.outputTokens", "gateway.overshoot"],
    names: ["tokens", "overshoot"],
    loose: ["16384", "60"],
    strict: ["1024", "10"],
    said: false,
  },
  gatewayProbe: {
    keys: [
      "gateway.probeBudget",
      "gateway.probeConcurrency",
      "gateway.verifyEvery",
      "gateway.verifyMaxAge",
      "gateway.verifyRetry",
      "gateway.probeBase",
    ],
    names: ["budget", "concurrency", "every", "maxAge", "retry", "base"],
    loose: ["150", "4", "180", "48", "30", "30"],
    strict: ["1200", "16", "20", "6", "5", "15"],
    said: false,
  },
  spendDetection: {
    keys: [
      "alerts.spendWindow",
      "alerts.spendBaseline",
      "alerts.spendRatio",
      "alerts.spendRegion",
      "alerts.spendModel",
    ],
    names: ["window", "baseline", "ratio", "region", "model"],
    loose: ["120", "72", "10", "50", "100"],
    strict: ["30", "24", "3", "5", "10"],
  },
  agentExecution: {
    keys: ["agent.requests", "agent.moneyMinute", "agent.moneyHour", "agent.alertsHour"],
    names: ["requests", "moneyMinute", "moneyHour", "alerts"],
    loose: ["120", "10", "100", "30"],
    strict: ["20", "2", "20", "6"],
  },
  agentEnvelope: {
    keys: ["agent.margin", "agent.dailyChange", "agent.dailyChanges", "agent.dailyModels"],
    names: ["margin", "change", "changes", "models"],
    loose: ["10", "20", "50", "20"],
    strict: ["25", "5", "5", "3"],
  },
} as const satisfies Record<PresetId, Preset>;

// Two values of a row are the same when they are the same switch or the same number, however it was typed ("10.0").
export function sameValue(a: SettingValue, b: SettingValue): boolean {
  if (typeof a === "string" && typeof b === "string") {
    return a.trim() !== "" && b.trim() !== "" && Number.isFinite(Number(a)) && Number.isFinite(Number(b))
      ? Number(a) === Number(b)
      : a === b;
  }
  return a === b;
}

export const hasSentence = (id: PresetId) => !("said" in presets[id]);

// recommendedOf is the group's 推荐: the rows' defaults, when the API has one for every row; otherwise there is none.
export function recommendedOf(
  id: PresetId,
  defaults: Partial<Record<SettingKey, SettingValue>>,
): readonly SettingValue[] | undefined {
  const values = presets[id].keys.map((key) => defaults[key]);
  return values.every((value) => value !== undefined && value !== "") ? (values as SettingValue[]) : undefined;
}

export function levelValues(
  id: PresetId,
  level: LevelId,
  recommended: readonly SettingValue[] | undefined,
): readonly SettingValue[] | undefined {
  return level === "recommended" ? recommended : presets[id][level];
}

// levelOf is the level the rows stand at, 自定义 when they match none, or when the person chose 自定义 and has not chosen
// a level since (their numbers may well equal one). A level that is not among the offered ones (offeredLevels) is none the
// rows can stand at, so rows that equal it are 自定义, as the control that does not have it shows them.
export function levelOf(
  id: PresetId,
  values: readonly SettingValue[],
  recommended: readonly SettingValue[] | undefined,
  custom: boolean,
  offered: readonly LevelId[],
): Level {
  if (custom) return "custom";
  const level = offered.find((candidate) => {
    const wanted = levelValues(id, candidate, recommended);
    return wanted?.every((value, at) => sameValue(value, values[at] as SettingValue));
  });
  return level ?? "custom";
}

// onItsSide is whether a value of 宽松 or 严格 lies on that level's side of 推荐 for a row: which way is looser is the
// design's (宽松 minus 严格 for the row), and a 推荐 the API gives that is beyond the design's level (a default that is
// itself the ceiling) leaves that level out, rather than a 宽松 that is tighter than 推荐.
function onItsSide(id: PresetId, level: "loose" | "strict", at: number, rec: SettingValue): boolean {
  const [loose, strict, value] = [presets[id].loose[at], presets[id].strict[at], presets[id][level][at]];
  if (typeof loose !== "string" || typeof strict !== "string" || typeof value !== "string") return true;
  const towardLoose = Math.sign(Number(loose) - Number(strict));
  const away = Math.sign(Number(value) - Number(rec)) * towardLoose;
  return level === "loose" ? away >= 0 : away <= 0;
}

// offeredLevels are the levels the group can be set to: 推荐 when it is known, and each other level whose every value the
// rows accept and that is on its side of 推荐.
export function offeredLevels(
  id: PresetId,
  recommended: readonly SettingValue[] | undefined,
  accepts: (key: SettingKey, value: SettingValue) => boolean,
): LevelId[] {
  return levelIds.filter((level) => {
    const values = levelValues(id, level, recommended);
    if (!values?.every((value, at) => accepts(presets[id].keys[at] as SettingKey, value))) return false;
    return (
      level === "recommended" ||
      !recommended ||
      values.every((_, at) => onItsSide(id, level, at, recommended[at] as SettingValue))
    );
  });
}

// What is said under a group's levels: its current values read back as one sentence (the design's second sentence,
// what the values would have done to recent traffic, needs a backend that does not exist and is not shown). The
// values are the rows' texts; a few are read into words first.
const duration = (t: TFunction<"admin">, minutes: number) =>
  minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} ${t("unit.hour")}` : `${minutes} ${t("unit.minute")}`;

export function factsOf(id: PresetId, values: readonly SettingValue[], t: TFunction<"admin">): Record<string, string> {
  const facts = Object.fromEntries(presets[id].names.map((name, at) => [name, String(values[at])]));
  if (id === "registrationBot") {
    facts.proof = t(values[0] === true ? "presets.proofOn" : "presets.proofOff", { bits: String(values[1]) });
  }
  if (id === "spendDetection") facts.window = duration(t, Number(values[0]));
  return facts;
}

// A group's rows, to the 推荐 each should show and whether the group stands at 自定义: what a row inside the group's
// fold needs to say "推荐 20 次" under itself.
export type PresetRows = {
  recommended: Partial<Record<SettingKey, SettingValue>>;
  custom: boolean;
};
export const PresetRowsContext = createContext<PresetRows | undefined>(undefined);
