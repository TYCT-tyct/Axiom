import i18next, { type TFunction } from "i18next";
import { expect, it } from "vitest";
import { alertTitle } from "./dashboard-todo";
import en from "./locales/en/dashboard";
import zh from "./locales/zh/dashboard";

// The kinds the alert events carry (docs/domains/observability.md「告警信号、事件与规则」 and the modules' signals).
const kinds = [
  "observability.write_lag",
  "observability.records_lost",
  "observability.archive_lag",
  "queue.discarded",
  "billing.settlement_anomaly",
  "billing.reconciliation_difference",
  "billing.charge_correction_borne",
  "billing.closed_account_credit",
  "billing.exchange.stale",
  "payments.discrepancy",
  "payments.query_paused",
  "payments.verify_failed",
  "payments.query_failed",
  "payments.rate_limited",
  "payments.merchant_unreadable",
  "accounts.authentication_failures",
  "accounts.account_suspended",
  "operations.agent_alert",
  "operations.approval_pending",
  "operations.audit_digest",
  "operations.audit_chain_fault",
  "operations.audit_chain_lag",
  "operations.audit_chain_check_overdue",
  "operations.audit_replica_lag",
  "operations.audit_replica_conflict",
  "operations.cap_drift",
  "routing.preset_refuses_all",
  "catalog.page_changed",
  "catalog.page_failed",
  "catalog.page_overdue",
  "suppliers.login_expired",
  "suppliers.sync_attention",
  "suppliers.task_stopped",
  "suppliers.pool_capacity",
  "suppliers.sources_unavailable",
  "suppliers.exhausted",
  "suppliers.low_balance",
  "suppliers.reconciliation_difference",
  "alert.channel_unavailable",
  "endpoint_still_down",
  "endpoint_removed",
  "endpoint_restored",
  "owned_endpoint_removed",
];

const supplier = "0193b8f0-0000-7000-8000-000000000001";
const credential = "0193b8f0-0000-7000-8000-000000000002";

async function wordsIn(language: "zh" | "en") {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: language,
    resources: { zh: { dashboard: zh }, en: { dashboard: en } },
    defaultNS: "dashboard",
    interpolation: { escapeValue: false },
  });
  return {
    t: i18n.t as unknown as TFunction<"dashboard">,
    hour: () => "",
    number: String,
    has: (key: string) => i18n.exists(key),
  };
}

it.each(["zh", "en"] as const)(
  "every alert kind reads as words in %s, never as its code or a key",
  async (language) => {
    const words = await wordsIn(language);
    for (const kind of kinds) {
      const title = alertTitle({ kind, key: supplier }, new Map([[supplier, "Relay A"]]), words);
      expect(title, kind).not.toContain(kind);
      expect(title, kind).not.toMatch(/todo\.|\{\{|undefined/);
    }
  },
);

it.each<{ case: string; event: Parameters<typeof alertTitle>[0]; want: string }>([
  {
    case: "the name the signal carries",
    event: { kind: "suppliers.low_balance", key: supplier, fields: { supplier: "Relay A", supplier_id: supplier } },
    want: "Relay A 余额低于告警线",
  },
  {
    case: "a key's wallet, by its last characters",
    event: {
      kind: "suppliers.low_balance",
      key: `${supplier}/${credential}`,
      fields: { supplier: "Relay A", supplier_id: supplier, key_hint: "…9f3a" },
    },
    want: "Relay A 的 Key …9f3a 余额低于告警线",
  },
  {
    case: "the account its key leads with, when the signal names none",
    event: { kind: "suppliers.low_balance", key: supplier },
    want: "Relay B 余额低于告警线",
  },
  {
    case: "an account no longer listed",
    event: { kind: "suppliers.low_balance", key: credential },
    want: "一个上游账号 余额低于告警线",
  },
  { case: "a kind without words", event: { kind: "node_unhealthy", key: "worker-1" }, want: "告警 node_unhealthy" },
])("an alert's title in words: $case", async ({ event, want }) => {
  expect(alertTitle(event, new Map([[supplier, "Relay B"]]), await wordsIn("zh"))).toBe(want);
});
