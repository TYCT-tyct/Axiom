import type { AdminSchemas } from "@axiom/api";

type Group = AdminSchemas["SupplierGroup"];
type SupplierModel = AdminSchemas["SupplierModel"];
type Endpoint = AdminSchemas["SupplierEndpoint"];

// What taking a group in or out does (adA_grpOn): a group never taken in and with no token yet is connected, with a
// token the system makes; one taken in before keeps its token and is switched back on; one in use is switched off. A
// group the supplier no longer lists, or one already where it is asked to go, has nothing to do (undefined). A node of
// an earlier release does not say how a group's key stands, and takes the plain switch.
export function groupMove(group: Group, hasToken: boolean, to: "on" | "off") {
  if (to === "off") return group.selected ? ("pause" as const) : undefined;
  if (group.selected || !group.present) return undefined;
  const fresh = !hasToken && group.key_state !== undefined && group.key_state !== "unavailable";
  return fresh ? ("connect" as const) : ("resume" as const);
}

// The five states a name of the account is in (上游的模型), in the design's order. 在路由里 reads the endpoint's
// switch until routing by model has its own (A9). The design's 忽略 has no operation; the names the intake leaves alone
// (old versions, snapshots, fine-tunes) take its place as 旧版本.
export const modelStates = ["inRoute", "listedOff", "unlisted", "unmatched", "outdated"] as const;
export type ModelState = (typeof modelStates)[number];

export function modelState(row: Pick<SupplierModel, "pile" | "endpoint_id">, endpoints: ReadonlyMap<string, Endpoint>) {
  switch (row.pile) {
    case "review":
      return "unmatched";
    case "known":
      return "unlisted";
    case "outdated":
      return "outdated";
    default:
      return row.endpoint_id && endpoints.get(row.endpoint_id)?.enabled ? "inRoute" : "listedOff";
  }
}
