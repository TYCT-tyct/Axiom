import { type AdminSchemas, adminApi, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { firstPage, pageSize } from "./queries";

const base = "/api/admin/v1";

// What a site's registration page reads: its rules and its registration codes.
export const siteRegistrationQuery = (siteId: AdminSchemas["SiteId"]) =>
  queryOptions({
    queryKey: [accountKey, "site-registration", siteId],
    queryFn: ({ signal }) =>
      unwrap(adminApi.GET(`${base}/sites/{site_id}/registration`, { params: { path: { site_id: siteId } }, signal })),
  });

// The site's registration codes, newest first.
export const registrationCodesQuery = (siteId: AdminSchemas["SiteId"]) =>
  infiniteQueryOptions({
    queryKey: [accountKey, "registration-codes", siteId],
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        adminApi.GET(`${base}/sites/{site_id}/registration/codes`, {
          params: { path: { site_id: siteId }, query: { cursor: pageParam, limit: pageSize } },
          signal,
        }),
      ),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
