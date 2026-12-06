import type { AdminSchemas } from "@axiom/api";
import { adminApi, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { infiniteQueryOptions } from "@tanstack/react-query";
import { firstPage, nextCursor, pageSize } from "../queries";

export type AccountFilters = { search?: string; kind?: AdminSchemas["AccountSummary"]["kind"] };

// The site's accounts, newest first, a page at a time.
export const accountsQuery = (filters: AccountFilters) =>
  infiniteQueryOptions({
    queryKey: [accountKey, "accounts", filters],
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        adminApi.GET("/api/admin/v1/accounts", {
          params: { query: { ...filters, cursor: pageParam, limit: pageSize } },
          signal,
        }),
      ),
    initialPageParam: firstPage,
    getNextPageParam: nextCursor,
  });
