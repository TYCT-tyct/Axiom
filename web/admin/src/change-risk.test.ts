import { expect, it } from "vitest";
import { keepsNoUndo, riskOf, strongest } from "./change-risk";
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
  ["reject-refund:r", "reject"],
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
  });
});
