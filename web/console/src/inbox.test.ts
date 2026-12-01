import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { kindTitle, leadOf, type Notice, noticeFacts, shownCount } from "./inbox-data";
import { inboxKinds, inboxOffChange, initialSettings, toggledInboxOff } from "./pages/notifications-data";

const t = ((key: string, vars?: Record<string, string>) =>
  vars ? `${key}:${Object.values(vars).join("|")}` : key) as unknown as TFunction;
const formats = {
  money: ({ amount, currency }: { amount: string; currency: string }) => `${currency} ${amount}`,
  dateTimeMinute: (at: Date) => `@${at.toISOString()}`,
};
const notice = (over: Partial<Notice>): Notice => ({
  id: "ntc_1",
  kind: "top_up",
  source: "s",
  value: "0",
  at: "2026-12-01T00:00:00Z",
  ...over,
});

describe("inbox rendering of a kind", () => {
  it("shows a kind it has no title for by its own name, and leads nowhere", () => {
    expect(kindTitle(t, "top_up")).toBe("inbox.kind.top_up");
    expect(kindTitle(t, "weekly_digest")).toBe("Weekly digest");
    expect(leadOf("weekly_digest")).toBeUndefined();
    expect(leadOf("key_expiring")?.to).toBe("/keys");
    expect(leadOf("top_up")?.to).toBe("/balance");
  });

  it.each([
    ["an amount in the site's currency", { kind: "top_up", value: "5000000000" }, "USD 5000000000"],
    ["no amount line for zero", { kind: "spend_anomaly", value: "0" }, ""],
    ["the factor version", { kind: "factor_changed", value: "3" }, "inbox.detail.version:3"],
    [
      "the place in the page's language",
      { kind: "new_location", location: { zh: "深圳", en: "Shenzhen" } },
      "inbox.detail.place:深圳",
    ],
    ["an unresolved place", { kind: "new_location" }, "inbox.detail.place:inbox.detail.unknownPlace"],
    ["the changed site", { kind: "site_payment_changed", detail: "Second" }, "inbox.detail.site:Second"],
    [
      "a key's name, last four and expiry",
      { kind: "key_expiring", value: "1767225600", detail: "ci\nabcd" },
      "inbox.detail.key:ci|abcd · inbox.detail.expires:@2026-01-01T00:00:00.000Z",
    ],
    [
      "a leaked key and where it was found",
      { kind: "key_leaked", value: "0", detail: "ci\nabcd\nhttps://github.com/x/y" },
      "inbox.detail.key:ci|abcd · https://github.com/x/y",
    ],
    ["the detail of a kind it does not know", { kind: "weekly_digest", detail: "three calls" }, "three calls"],
    ["nothing for a kind without a fact", { kind: "weekly_digest" }, ""],
  ])("shows %s", (_name, over, want) => {
    expect(noticeFacts(t, notice(over), formats, "USD", "zh-CN")).toBe(want);
  });

  it("shows the English place to an English page", () => {
    const over = { kind: "new_location", location: { zh: "深圳", en: "Shenzhen" } };
    expect(noticeFacts(t, notice(over), formats, "USD", "en")).toBe("inbox.detail.place:Shenzhen");
  });

  it("counts up to 99 and then says so", () => {
    expect([0, 99, 100].map((n) => shownCount(n, "99+"))).toEqual(["0", "99", "99+"]);
  });
});

describe("the in-app column", () => {
  it("is on for every kind until the user turns it off, and names the kinds a later unit adds", () => {
    expect(initialSettings({}).inboxOff).toEqual([]);
    expect(initialSettings({ inbox_off: ["top_up"] }).inboxOff).toEqual(["top_up"]);
    expect(inboxKinds.keyLeak).toBe("key_leaked");
    expect(inboxKinds.keyExpiring).toBe("key_expiring");
  });

  it("toggles a kind and sends the set only when it changed", () => {
    expect(toggledInboxOff([], "top_up")).toEqual(["top_up"]);
    expect(toggledInboxOff(["top_up", "low_balance"], "top_up")).toEqual(["low_balance"]);
    const stored = { inbox_off: ["low_balance", "top_up"] };
    expect(inboxOffChange(initialSettings(stored), stored)).toEqual({});
    expect(inboxOffChange({ ...initialSettings(stored), inboxOff: ["top_up", "low_balance"] }, stored)).toEqual({});
    expect(inboxOffChange({ ...initialSettings(stored), inboxOff: ["top_up"] }, stored)).toEqual({
      inbox_off: ["top_up"],
    });
    expect(inboxOffChange({ ...initialSettings({}), inboxOff: [] }, {})).toEqual({});
  });
});
