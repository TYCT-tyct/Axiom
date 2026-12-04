import { type AdminSchemas, adminApi, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { queryOptions, useQueries } from "@tanstack/react-query";
import type { SettingsPage } from "./settings-registry";

type SiteId = AdminSchemas["SiteId"];
type Entry = AdminSchemas["AuditEntry"];

// 最近的修改 of a settings page (the side column): the last changes the audit log has for the page. The log's filters are
// exact, so a page is the actions its writes leave, each asked for on its own and the newest of all taken: the log has no
// filter for "this page". A write that names a site in the log is asked for with this site only. The agent's price
// envelope names its site only as the object's ID, in another form than the site's, so it is asked for whole: whoever may
// read the log reads it there too. Pages that write for the whole platform name no site.
type Source = { action: string; site?: true };

export const pageSources: Record<SettingsPage, readonly Source[]> = {
  site: [
    { action: "site_system.update", site: true },
    { action: "site_brand.update", site: true },
    { action: "site_settings.update", site: true },
    { action: "admin_settings.update" },
  ],
  signin: [{ action: "site_sign_in.update", site: true }],
  registration: [{ action: "site_registration.update", site: true }],
  session: [
    { action: "site_settings.update", site: true },
    { action: "site_login_limits.update", site: true },
  ],
  limits: [
    { action: "site_key_limits.update", site: true },
    { action: "site_workspace_limit.update", site: true },
    { action: "site_settings.update", site: true },
  ],
  payments: [
    { action: "payment_settings.update", site: true },
    { action: "billing.top_up_buffer.update", site: true },
  ],
  mail: [{ action: "smtp_config.update" }],
  gateway: [{ action: "segment_settings.update" }, { action: "probe_settings.update" }, { action: "retention.update" }],
  alerts: [{ action: "alert_configuration.update" }],
  agent: [{ action: "agent_limits.set" }, { action: "price_envelope.set" }],
};

const recentCount = 3;
const day = 86_400_000;
// The log answers for at most 31 days at a time, and by default for the last day.
export const recentDays = 30;

// The sources a page asks: one that needs a site is asked only where the page has one, never for every site.
export const sourcesOf = (page: SettingsPage, siteId: SiteId | undefined) =>
  pageSources[page].filter((source) => !source.site || siteId !== undefined);

const sourceQuery = (source: Source, siteId: SiteId | undefined) =>
  queryOptions({
    queryKey: [accountKey, "settings-recent", source.action, source.site ? siteId : null],
    queryFn: ({ signal }) =>
      unwrap(
        adminApi.GET("/api/admin/v1/audit", {
          params: {
            query: {
              action: source.action,
              site_id: source.site ? siteId : undefined,
              since: new Date(Date.now() - recentDays * day).toISOString(),
              limit: recentCount,
            },
          },
          signal,
        }),
      ),
  });

// latest is the newest entries of all the lists, newest first. Each list is newest first and holds at most as many as are
// taken, so the newest of the whole are among them.
export function latest(lists: readonly (readonly Entry[])[], count = recentCount): Entry[] {
  return lists
    .flat()
    .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""))
    .slice(0, count);
}

export type Recent = { pending: boolean; error: unknown; entries: Entry[] };

// useRecentChanges is the page's last changes, or why they are not known: a list still on its way is pending, and one
// that failed is an error, so that "nobody changed anything" is only ever said of lists that all arrived.
export function useRecentChanges(page: SettingsPage, siteId: SiteId | undefined): Recent {
  const results = useQueries({ queries: sourcesOf(page, siteId).map((source) => sourceQuery(source, siteId)) });
  const failed = results.find((result) => result.isError);
  return {
    pending: !failed && results.some((result) => result.isPending),
    error: failed?.error,
    entries: latest(results.map((result) => result.data?.data ?? [])),
  };
}
