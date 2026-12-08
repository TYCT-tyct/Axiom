import type { AdminSchemas } from "@axiom/api";
import type { Problem } from "./change";

type Limits = AdminSchemas["RoutingPresetLimits"];

const mib = 1024 * 1024;
const layers = ["platform", "site", "account", "workspace"] as const;
type Layer = (typeof layers)[number];

type LimitKey =
  | `routing.${Layer}${"Active" | "Total"}`
  | "routing.kept"
  | "routing.globalPresets"
  | "routing.globalBytes";

// One number of the record: the setting row that edits it, where the server points at it, the bounds the contract states,
// and how it is read from and written into the record. The bytes of the global budget are typed in MiB: a value divided by
// a power of two prints exactly and reads back to the same bytes.
export type LimitField = {
  key: LimitKey;
  name: string;
  min: number;
  max: number;
  unit: number;
  get: (limits: Limits) => number | undefined;
  set: (limits: Limits, value: number) => void;
};

const layerField = (layer: Layer, label: "active" | "total", max: number): LimitField => ({
  key: `routing.${layer}${label === "active" ? "Active" : "Total"}`,
  name: `${layer}/${label}`,
  min: 1,
  max,
  unit: 1,
  get: (limits) => limits[layer]?.[label],
  set: (limits, value) => {
    limits[layer] = { ...limits[layer], [label]: value };
  },
});

export const limitFields: LimitField[] = [
  ...layers.flatMap((layer) => [layerField(layer, "active", 500), layerField(layer, "total", 5000)]),
  {
    key: "routing.kept",
    name: "kept_versions",
    min: 50,
    max: 500,
    unit: 1,
    get: (limits) => limits.kept_versions,
    set: (limits, value) => {
      limits.kept_versions = value;
    },
  },
  {
    key: "routing.globalPresets",
    name: "global/presets",
    min: 1,
    max: 1_000_000,
    unit: 1,
    get: (limits) => limits.global?.presets,
    set: (limits, value) => {
      limits.global = { ...limits.global, presets: value };
    },
  },
  {
    key: "routing.globalBytes",
    name: "global/bytes",
    min: 1,
    max: 2048,
    unit: mib,
    get: (limits) => limits.global?.bytes,
    set: (limits, value) => {
      limits.global = { ...limits.global, bytes: value };
    },
  },
];

// readLimits turns what the rows hold, by field name, into the record: a field left empty is left out, so the server
// applies the default in code, and a value outside its bounds is refused before the request. That a layer's live limit is
// at most its total is the server's to check, with the defaults filling the rest.
export function readLimits(values: Record<string, string>, problem: string): Limits | Problem {
  const out: Limits = {};
  for (const field of limitFields) {
    const typed = (values[field.name] ?? "").trim();
    if (typed === "") {
      continue;
    }
    const number = Number(typed);
    const value = number * field.unit;
    if (!(number >= field.min && number <= field.max && Number.isInteger(value))) {
      return { problem };
    }
    field.set(out, value);
  }
  return out;
}

// The text a row holds for a field: the saved number in the row's unit, or the default's where nothing is saved. A size
// saved through the API in bytes that are not whole MiB is shown in MiB with its fraction, never rounded.
export const limitText = (field: LimitField, view: AdminSchemas["RoutingPresetLimitsView"]) => {
  const value = field.get(view.limits) ?? field.get(view.defaults);
  return value === undefined ? "" : String(value / field.unit);
};

// The record a submit sends: the fields the server already holds, and those whose row was changed; a field at the
// default, never set and not touched, stays left to the default in code. A row's text must be one readLimits takes.
export function limitsOf(
  view: AdminSchemas["RoutingPresetLimitsView"],
  text: (field: LimitField) => string,
  problem: string,
): Limits | Problem {
  const kept = Object.fromEntries(
    limitFields.map((field) => [
      field.name,
      field.get(view.limits) !== undefined || text(field) !== limitText(field, view) ? text(field) : "",
    ]),
  );
  return readLimits(kept, problem);
}
