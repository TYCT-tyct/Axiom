import { type AdminSchemas, adminApi, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { firstPage, nextCursor, pageSize } from "./queries";

const base = "/api/admin/v1";

// What the account page reads besides the account: its keys, and how its failover is set.
export const accountKeysQuery = (id: AdminSchemas["AccountId"]) =>
  infiniteQueryOptions({
    queryKey: [accountKey, "account-keys", id],
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        adminApi.GET(`${base}/accounts/{account_id}/keys`, {
          params: { path: { account_id: id }, query: { cursor: pageParam, limit: pageSize } },
          signal,
        }),
      ),
    initialPageParam: firstPage,
    getNextPageParam: nextCursor,
  });

export const accountFailoverQuery = (id: AdminSchemas["AccountId"]) =>
  queryOptions({
    queryKey: [accountKey, "account-failover", id],
    queryFn: ({ signal }) =>
      unwrap(adminApi.GET(`${base}/accounts/{account_id}/failover`, { params: { path: { account_id: id } }, signal })),
  });
