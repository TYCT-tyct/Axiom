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
// (old versions, snapshots, fine-tunes) take its place as 旧版本. A sixth, 上游已撤下, is an endpoint whose name the
// supplier no longer lists (withdrawnOf): it keeps its switch, so it stays reachable here.
export const modelStates = ["inRoute", "listedOff", "unlisted", "unmatched", "outdated", "withdrawn"] as const;
export type ModelState = (typeof modelStates)[number];

// The account's endpoints that no listed name points at any more, as names of their own.
export function withdrawnOf(names: readonly Pick<SupplierModel, "endpoint_id">[], endpoints: readonly Endpoint[]) {
  const named = new Set(names.flatMap((name) => (name.endpoint_id ? [name.endpoint_id] : [])));
  return endpoints
    .filter((endpoint) => !named.has(endpoint.id))
    .map(
      (endpoint): SupplierModel => ({
        group_id: endpoint.group_id,
        upstream_name: endpoint.upstream_name,
        formats: endpoint.formats,
        pile: "listed",
        first_seen_at: "",
        model_id: endpoint.model_id,
        endpoint_id: endpoint.id,
      }),
    );
}

export function modelState(
  row: Pick<SupplierModel, "pile" | "endpoint_id">,
  endpoints: ReadonlyMap<string, Endpoint>,
): ModelState {
  switch (row.pile) {
    case "review":
      return "unmatched";
    case "known":
      return "unlisted";
    case "outdated":
      return "outdated";
    default: {
      // Only an enabled endpoint whose cost is known can be called (SupplierEndpoint).
      const endpoint = row.endpoint_id ? endpoints.get(row.endpoint_id) : undefined;
      return endpoint?.enabled && endpoint.cost_state === "known" ? "inRoute" : "listedOff";
    }
  }
}

export const nameKey = (row: Pick<SupplierModel, "group_id" | "upstream_name">) =>
  `${row.group_id}/${row.upstream_name}`;

// How far along a name is: a name moves from unmatched through not listed and listed to in routing.
const advance: Record<ModelState, number> = {
  outdated: 0,
  unmatched: 0,
  unlisted: 1,
  withdrawn: 2,
  listedOff: 3,
  inRoute: 4,
};

// accountNames is every name of the account with its state, one row to a (group, name). The four piles are read one
// after another, so a name moved from one to another in between is in two reads, or an endpoint made after the pile
// that lacks it was read is in the withdrawn ones too: the row kept is the most advanced, in the place the name was first
// read.
export function accountNames(names: readonly SupplierModel[], endpoints: readonly Endpoint[]) {
  const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint] as const));
  const rows = new Map<string, SupplierModel & { state: ModelState }>();
  for (const row of [
    ...names.map((name) => ({ ...name, state: modelState(name, byId) })),
    ...withdrawnOf(names, endpoints).map((name) => ({ ...name, state: "withdrawn" as const })),
  ]) {
    const was = rows.get(nameKey(row));
    if (!was || advance[row.state] > advance[was.state]) rows.set(nameKey(row), row);
  }
  return [...rows.values()];
}
