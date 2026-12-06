import { expect, it } from "vitest";
import { keepsNoUndo, kindNames, riskOf, strongest } from "./change-risk";
import { settingKeys, settingsRegistry } from "./settings-registry";

it.each([
  ["credit-grant:acc_1", "money"],
  ["tier-markup:t1", "money"],
  ["platform-grant:u:admin", "access"],
  ["operations-credential:new", "access"],
  ["routing-limits", "access"],
  ["source-class-retire:x", "gone"],
  ["announcement-withdraw:s:a", "gone"],
  ["announcement-publish:s", "public"],
  ["approve-operations-approval:ap", "approve"],
  ["reject-operations-approval:ap", "reject"],
  ["approve-refund:r", "refundApprove"],
  ["reject-refund:r", "refundReject"],
  ["ops-cap:site:spend", "money"],
  ["ops-cap-repair:site:spend", "money"],
  ["supplier-credential-limits:c1", "access"],
  ["alert-configuration", undefined],
])("%s is %s", (operation, risk) => {
  expect(riskOf(operation, {})).toBe(risk);
});

it("takes the caller's risk first, then the kind's, then a danger or a typed name as a removal", () => {
  expect(riskOf("alert-configuration", { risk: "public" })).toBe("public");
  expect(riskOf("credit-grant:a", { risk: "access" })).toBe("access");
  expect(riskOf("alert-configuration", { danger: true })).toBe("gone");
  expect(riskOf("alert-configuration", { confirm: "name" })).toBe("gone");
  // a change that is about money stays money when it is also confirmed
  expect(riskOf("credit-grant:a", { danger: true, confirm: "x" })).toBe("money");
});

it("takes the strongest of several risks, in the order the design lists them", () => {
  expect(strongest([undefined, "public", "access", "money"])).toBe("money");
  expect(strongest(["public", "access"])).toBe("access");
  expect(strongest([undefined])).toBeUndefined();
  expect(strongest([])).toBeUndefined();
});

// The eight kinds the design gives no undo: nothing takes them back (admin-final doc, 提交之后).
it.each([
  "supplier-remove:s",
  "source-class-retire:x",
  "operations-credential-revoke:c",
  "disable-redeem-code:c",
  "site-oauth-provider-remove:s:github",
  "announcement-withdraw:s:a",
  "approve-refund:r",
  "reject-refund:r",
  "subscription-refund-request:a",
  "subscription-refund-approve:a",
  "credit-grant:a",
])("%s is given no undo", (operation) => {
  expect(keepsNoUndo(operation)).toBe(true);
});

it.each(["account-suspension:a", "tier-state:t", "platform-grant:u:admin", "settings:mail"])(
  "%s may be undone",
  (operation) => {
    expect(keepsNoUndo(operation)).toBe(false);
  },
);

// adKRisk in admin_set2.js, with the registration lists that decide who can sign up added.
it("classes the settings the design says touch money, access or what everyone sees, and no others", () => {
  const risky = Object.fromEntries(
    settingKeys.flatMap((key) => {
      const { risk } = settingsRegistry[key] as { risk?: string };
      return risk ? [[key, risk]] : [];
    }),
  );
  expect(risky).toEqual({
    "site.pricesPublic": "public",
    "site.billing": "money",
    "signin.domain": "access",
    "signin.passkeys": "access",
    "registration.mode": "access",
    "registration.allow": "access",
    "registration.deny": "access",
    "payments.open": "money",
    "payments.min": "money",
    "payments.max": "money",
    "payments.buffer": "money",
    "mail.password": "access",
    "agent.moneyMinute": "money",
    "agent.moneyHour": "money",
    "agent.margin": "money",
    "agent.dailyChange": "money",
    "agent.dailyChanges": "money",
    "agent.dailyModels": "money",
    "pricing.floor": "money",
    "pricing.change": "money",
    "pricing.up": "money",
    "pricing.byok": "money",
  });
});

// Every change dialog names the kind of change it makes (the head of its operation), and kinds says what each risks. The
// heads are read from the `operation=` of the dialogs in the sources (not from change-risk.ts, so a key whose last
// dialog is gone is stale), and the table must hold exactly those: a new or renamed dialog fails until someone has said
// what it risks. An operation built from a variable cannot be read, so each of those is listed here with the heads it
// makes; one that is not listed fails.
const files = import.meta.glob<string>("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });
const code = Object.entries(files)
  .filter(([name]) => !/\.test\.|\.gen\.|\/change-risk\.ts$/.test(name))
  .map(([, text]) => text)
  .join("\n");

// By the start of the expression after `operation=`. A pass-through names none: its heads are its callers' own.
const built: Record<string, string[]> = {
  "{`${kind}-refund": ["approve-refund", "reject-refund"],
  "{`${kind}-operations-approval": ["approve-operations-approval", "reject-operations-approval"],
  "{`suppliers-${action}": ["suppliers-sync", "suppliers-test", "suppliers-pause"],
  "{`groups-${to}": ["groups-on", "groups-off"],
  "{`${operation}-test`}": ["file-parser-settings-test"],
  "{operation}": [],
  "{drafts.scope}": [],
};

function heads() {
  const found = new Set<string>();
  const unlisted: string[] = [];
  for (const [, expression] of code.matchAll(/\boperation=(.*)/g)) {
    const text = expression as string;
    const clean = text.replace(/\$\{[^}]*\}/g, "[var]");
    const listed = Object.keys(built).find((start) => text.startsWith(start));
    if (listed) {
      for (const head of built[listed] as string[]) found.add(head);
      continue;
    }
    // A name cut off at a variable ("suppliers-${action}") or a variable of its own is built, and must be listed.
    if (/[`"][a-z][a-z0-9-]*-\$\{|^\{`\$\{|^\{[\w.]+\}/.test(text)) unlisted.push(text);
    for (const [, head] of clean.matchAll(/[`"]([a-z][a-z0-9-]*)(?=[:`"])/g)) found.add(head as string);
  }
  return { found, unlisted };
}

it("lists every operation head some dialog uses, and nothing else", () => {
  const { found, unlisted } = heads();
  expect(unlisted).toEqual([]);
  expect(found.size).toBeGreaterThan(50);
  expect([...found].filter((head) => !kindNames.includes(head))).toEqual([]);
  expect(kindNames.filter((name) => !found.has(name))).toEqual([]);
});

// A write-only secret's old value is not known, so the registry says so and its change gets no undo.
it("marks every write-only secret setting as one, and a setting is never both a secret and told", () => {
  const secrets = [...code.matchAll(/<SecretSetting[^>]*?setting="([\w.]+)"/gs)].map((found) => found[1]);
  expect(secrets).not.toEqual([]);
  for (const key of secrets)
    expect((settingsRegistry as Record<string, { secret?: true }>)[key as string]?.secret).toBe(true);
  for (const key of settingKeys) {
    const entry = settingsRegistry[key] as { secret?: true; plain?: true };
    expect(entry.secret && entry.plain).toBeFalsy();
  }
});
