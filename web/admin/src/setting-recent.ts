import { type AdminOperation, type AdminSchemas, adminApi, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { queryOptions, useQueries } from "@tanstack/react-query";
import type { SettingsPage } from "./settings-registry";

type SiteId = AdminSchemas["SiteId"];
type Entry = AdminSchemas["AuditEntry"];

// 最近的修改 of a settings page (the side column): the last changes the audit log has for the page. The log's filters are
// exact, so a page is the actions its writes leave, each asked for on its own and the newest of all taken: the log has no
// filter for "this page". What a page writes is one table (pageWrites) and what each write leaves in the log another
// (operationAudit); the page's actions are derived from the two, so a write that is in the first and not the second does
// not compile, and a registered setting's operation that the first lacks fails its test.
//
// Where an action is written for a site, `of` says how the log names it: "site" (the entry's site) or "object" (the
// entry's object is the site, its ID written as a UUID, as the price envelope's is). An action that names no site at all
// is the platform's, and a page of the platform asks for it whole.
type Source = { action: string; of?: "site" | "object" };

type WriteOperation = Extract<
  AdminOperation,
  | "setSystemSettings"
  | "updateSiteBrand"
  | "updateSiteSettings"
  | "setAdminActionSettings"
  | "updateSiteLogo"
  | "updateSiteSignIn"
  | "setSiteOAuthProvider"
  | "deleteSiteOAuthProvider"
  | "updateSiteRegistration"
  | "createRegistrationCode"
  | "revokeRegistrationCode"
  | "updateSiteLoginLimits"
  | "updateSiteKeyLimits"
  | "updateSiteWorkspaceLimit"
  | "setPaymentSettings"
  | "createMerchant"
  | "updateMerchant"
  | "disableMerchant"
  | "setMailSettings"
  | "setSegmentSettings"
  | "setQualityProbeSettings"
  | "setRetention"
  | "setAlertConfiguration"
  | "rotateAlertWebhookSecret"
  | "updatePricePolicy"
  | "setOperationsAgentLimits"
  | "setOperationsPriceEnvelope"
  | "createOperationsCredential"
  | "rotateOperationsCredential"
  | "revokeOperationsCredential"
  | "stopOperationsAgent"
  | "setOperationsCapPolicy"
  | "repairOperationsCapCounters"
  | "setPlatformRoutingDefault"
  | "setSiteRoutingDefault"
  | "setRoutingPresetSuspension"
  | "setRoutingPresetLimits"
  | "setFileParserSettings"
  | "setSearchSettings"
  | "publishLegalDocument"
  | "setRateLimit"
>;

// Every change a page can make, the rows in its cards and the dialogs of its other cards alike.
export const pageWrites: Record<SettingsPage, readonly WriteOperation[]> = {
  site: ["setSystemSettings", "updateSiteBrand", "updateSiteSettings", "setAdminActionSettings", "updateSiteLogo"],
  signin: ["updateSiteSignIn", "setSiteOAuthProvider", "deleteSiteOAuthProvider"],
  registration: ["updateSiteRegistration", "createRegistrationCode", "revokeRegistrationCode"],
  session: ["updateSiteSettings", "updateSiteLoginLimits"],
  limits: ["updateSiteKeyLimits", "updateSiteWorkspaceLimit", "updateSiteSettings"],
  payments: ["setPaymentSettings", "createMerchant", "updateMerchant", "disableMerchant"],
  mail: ["setMailSettings"],
  pricing: ["updatePricePolicy"],
  plugins: ["setFileParserSettings", "setSearchSettings"],
  routing: [
    "setPlatformRoutingDefault",
    "setSiteRoutingDefault",
    "setRoutingPresetSuspension",
    "setRoutingPresetLimits",
  ],
  gateway: ["setSegmentSettings", "setQualityProbeSettings", "setRetention"],
  alerts: ["setAlertConfiguration", "rotateAlertWebhookSecret"],
  agent: [
    "setOperationsAgentLimits",
    "setOperationsPriceEnvelope",
    "createOperationsCredential",
    "rotateOperationsCredential",
    "revokeOperationsCredential",
    "stopOperationsAgent",
    "setOperationsCapPolicy",
    "repairOperationsCapCounters",
  ],
  legal: ["publishLegalDocument"],
  rateLimits: ["setRateLimit"],
};

// The audit entries a write leaves, by the action's name in the backend (the `Action` of its audit.Event).
export const operationAudit: Record<WriteOperation, readonly Source[]> = {
  setSystemSettings: [{ action: "site_system.update", of: "site" }],
  updateSiteBrand: [{ action: "site_brand.update", of: "site" }],
  updateSiteSettings: [{ action: "site_settings.update", of: "site" }],
  setAdminActionSettings: [{ action: "admin_settings.update" }],
  updateSiteLogo: [{ action: "site_logo.update", of: "site" }],
  updateSiteSignIn: [{ action: "site_sign_in.update", of: "site" }],
  setSiteOAuthProvider: [{ action: "site_oauth_provider.set", of: "site" }],
  deleteSiteOAuthProvider: [{ action: "site_oauth_provider.delete", of: "site" }],
  updateSiteRegistration: [{ action: "site_registration.update", of: "site" }],
  createRegistrationCode: [{ action: "registration_code.create", of: "site" }],
  revokeRegistrationCode: [{ action: "registration_code.revoke", of: "site" }],
  updateSiteLoginLimits: [{ action: "site_login_limits.update", of: "site" }],
  updateSiteKeyLimits: [{ action: "site_key_limits.update", of: "site" }],
  updateSiteWorkspaceLimit: [{ action: "site_workspace_limit.update", of: "site" }],
  setPaymentSettings: [
    { action: "payment_settings.update", of: "site" },
    { action: "billing.top_up_buffer.update", of: "site" },
  ],
  createMerchant: [{ action: "merchant.create", of: "site" }],
  updateMerchant: [{ action: "merchant.update", of: "site" }],
  disableMerchant: [{ action: "merchant.disable", of: "site" }],
  setMailSettings: [{ action: "smtp_config.update" }],
  setSegmentSettings: [{ action: "segment_settings.update" }],
  setQualityProbeSettings: [{ action: "probe_settings.update" }],
  setRetention: [{ action: "retention.update" }],
  setAlertConfiguration: [{ action: "alert_configuration.update" }],
  rotateAlertWebhookSecret: [{ action: "alert_channel.rotate_secret" }],
  updatePricePolicy: [{ action: "price_policy.update" }],
  setOperationsAgentLimits: [{ action: "agent_limits.set" }],
  setOperationsPriceEnvelope: [{ action: "price_envelope.set", of: "object" }],
  createOperationsCredential: [{ action: "operations_credential.create" }],
  rotateOperationsCredential: [{ action: "operations_credential.rotate" }],
  revokeOperationsCredential: [{ action: "operations_credential.revoke" }],
  stopOperationsAgent: [{ action: "operations_agent.stop" }],
  setOperationsCapPolicy: [{ action: "cap_policy.set" }],
  repairOperationsCapCounters: [{ action: "cap_counters.repair" }],
  setPlatformRoutingDefault: [{ action: "routing.default.update" }],
  setSiteRoutingDefault: [{ action: "routing.default.update" }],
  setRoutingPresetSuspension: [{ action: "routing.presets.suspend" }, { action: "routing.presets.resume" }],
  setRoutingPresetLimits: [{ action: "routing.limits.update" }],
  setFileParserSettings: [{ action: "file_parser_config.update" }],
  setSearchSettings: [{ action: "search_engines.update" }],
  publishLegalDocument: [{ action: "site_legal_document.publish", of: "site" }],
  setRateLimit: [{ action: "rate_limit.update" }],
};

const sourcesOfPage = (page: SettingsPage): Source[] => {
  const all = pageWrites[page].flatMap((operation) => operationAudit[operation]);
  return all.filter((source, at) => all.findIndex((other) => other.action === source.action) === at);
};

const recentCount = 3;
const day = 86_400_000;
// The log answers for at most 31 days at a time, and by default for the last day.
export const recentDays = 30;

// The sources a page asks: one that needs a site is asked only where the page has one, never for every site.
export const sourcesOf = (page: SettingsPage, siteId: SiteId | undefined) =>
  sourcesOfPage(page).filter((source) => !source.of || siteId !== undefined);

const crockford = "0123456789abcdefghjkmnpqrstvwxyz";

// uuidOf is the UUID behind a TypeID, which is how the log names an object that is a site (typeid.go: 26 base32
// characters, the first of them 0 to 7); undefined for anything else.
export function uuidOf(id: string): string | undefined {
  const suffix = id.slice(id.lastIndexOf("_") + 1);
  if (!/^[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(suffix)) return undefined;
  const bits = [...suffix].reduce((n, c) => n * 32n + BigInt(crockford.indexOf(c)), 0n);
  const hex = bits.toString(16).padStart(32, "0");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

const sourceQuery = (source: Source, siteId: SiteId | undefined) =>
  queryOptions({
    queryKey: [accountKey, "settings-recent", source.action, source.of ? siteId : null],
    queryFn: ({ signal }) =>
      unwrap(
        adminApi.GET("/api/admin/v1/audit", {
          params: {
            query: {
              action: source.action,
              site_id: source.of === "site" ? siteId : undefined,
              target_id: source.of === "object" && siteId ? uuidOf(siteId) : undefined,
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
