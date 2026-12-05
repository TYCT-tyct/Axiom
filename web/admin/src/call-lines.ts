import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { useQueries } from "@tanstack/react-query";
import { supplierQuery } from "./queries";

type Attempt = Pick<AdminSchemas["AdminAttempt"], "endpoint_id">;
type Detail = Pick<AdminSchemas["SupplierDetail"], "supplier" | "groups"> & {
  endpoints?: Pick<AdminSchemas["SupplierEndpoint"], "id" | "group_id">[];
};

// The line an attempt went to, as the design writes it in a call's route: the upstream account and its group. An attempt
// names an endpoint, and the endpoint its group, taken in or not now: a call made before the group was taken out still
// names it. Nothing is said of an endpoint that is gone.
export function attemptLine(details: readonly Detail[], attempt: Attempt) {
  for (const { supplier, groups, endpoints } of details) {
    const group = endpoints?.find((endpoint) => endpoint.id === attempt.endpoint_id)?.group_id;
    const named = groups.find((one) => one.id === group);
    if (named) return `${supplier.name} / ${named.name}`;
  }
  return undefined;
}

// useAttemptLines reads the suppliers a call's attempts went to (the queries are the ones the upstream pages share) and
// names each attempt's line. A session that may not read suppliers names none, and the route shows the endpoint's ID.
export function useAttemptLines(attempts: readonly (Attempt & { supplier_id?: string })[]) {
  const allowed = can(useSession(), "suppliers.view");
  const ids = [...new Set(attempts.flatMap((attempt) => attempt.supplier_id ?? []))];
  const details = useQueries({ queries: ids.map((id) => ({ ...supplierQuery(id), enabled: allowed })) });
  const read = details.flatMap((detail) => detail.data ?? []);
  return (attempt: Attempt) => attemptLine(read, attempt);
}
