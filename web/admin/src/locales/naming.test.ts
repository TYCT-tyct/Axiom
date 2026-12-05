import { expect, it } from "vitest";

// The design's 叫法: 「渠道」 is only a payment channel or a notification channel; an upstream is always 「上游账号」. Every
// message of the admin is read, in both languages, and a 渠道 (in English a "channel") is allowed only under the
// message keys below, which are about payments, refunds and the alerts' notification channels. A new message that calls
// an upstream a channel fails here; one that is about payments goes into this list.
const paymentOrNotice = [
  "alert-configuration.",
  "approvals.done.refund",
  "audit-events.alert_channel.",
  "dashboard.todo.alerts.alert.",
  "dashboard.todo.alerts.payments.",
  "orders.",
  "payment-discrepancies.",
  "setting-presets.rail.events.alert_channel.",
  "setting-words.setting.payments.",
  "settings.payments.",
  "subscriptions.grant.",
  "users.credit.",
];

type Tree = { [key: string]: string | Tree };

function strings(tree: Tree | undefined, path: string): [string, string][] {
  return Object.entries(tree ?? {}).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${path}${key}`, value] as [string, string]] : strings(value, `${path}${key}.`),
  );
}

// Each message file by its name; index.ts only gathers the others.
const files = (modules: Record<string, { default?: Tree }>) =>
  Object.entries(modules).flatMap(([file, module]) =>
    file.endsWith("/index.ts") ? [] : strings(module.default, `${file.replace(/^.*\/(.*)\.ts$/, "$1")}.`),
  );

const zh = files(import.meta.glob<{ default?: Tree }>("./zh/*.ts", { eager: true }));
const en = files(import.meta.glob<{ default?: Tree }>("./en/*.ts", { eager: true }));

const misnamed = (messages: [string, string][], word: RegExp) =>
  messages
    .filter(([key, text]) => word.test(text) && !paymentOrNotice.some((allowed) => key.startsWith(allowed)))
    .map(([key]) => key);

it.each([
  ["zh", zh, /渠道/],
  ["en", en, /channel/i],
] as const)("calls an upstream 上游账号, never 渠道, in %s", (_, messages, word) => {
  expect(messages.length).toBeGreaterThan(500);
  expect(misnamed(messages, word)).toEqual([]);
});

it("still lets the payment and notification messages say 渠道, and lists no key that has none", () => {
  for (const allowed of paymentOrNotice) {
    expect(
      zh.some(([key, text]) => key.startsWith(allowed) && /渠道/.test(text)),
      allowed,
    ).toBe(true);
  }
  expect(misnamed([["upstream.channels.count", "渠道"]], /渠道/)).toEqual(["upstream.channels.count"]);
  expect(misnamed([["orders.drawer.tradeNo", "渠道单号"]], /渠道/)).toEqual([]);
});
