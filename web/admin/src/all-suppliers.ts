import type { AdminSchemas } from "@axiom/api";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEveryPage } from "./every-page";
import { suppliersQuery } from "./queries";

// useAllSuppliers reads every page of the supplier list, for what needs them all rather than a page to show: a picker,
// a count, the names of the lines. ready is false until the last page is in, and stays false after a page failed (an
// empty list is then not "no suppliers"); query is where a page shows the failure. A page that lists suppliers for the
// person to read keeps its own paging (the channels tab).
export function useAllSuppliers(enabled = true) {
  const list = useInfiniteQuery({ ...suppliersQuery(), enabled });
  useEveryPage(list, enabled);
  const { hasNextPage } = list;
  const suppliers: AdminSchemas["Supplier"][] = list.data?.pages.flatMap((page) => page.data) ?? [];
  // query is the list's own state, for a page that shows it loading or failing (DataState).
  return { suppliers, ready: enabled && list.isSuccess && !hasNextPage, query: list };
}
