import i18next, { type TFunction } from "i18next";
import { expect, it } from "vitest";
import { alertTitle } from "./dashboard-todo";
import en from "./locales/en/dashboard";
import zh from "./locales/zh/dashboard";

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
