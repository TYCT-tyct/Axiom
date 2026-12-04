// What kind of write a change is, for the two things the design's one write flow (adChange in admin_core.js) decides
// from it: whether the dialog says the change is risky (adRiskOf), and whether it may offer an undo. Both are kept by the
// kind of change, which is the operation a dialog names (its id before the first colon), so a page does not have to say
// it again and a new page that makes a change of a known kind gets it right. A page may still pass its own risk.

// The classes of adRiskT, in the order adRiskOf tries them: a change that is several things is the first of these.
// A payment refund has its own (orders/refund-approval.ts picks the approval's): their copy says what
// approvePaymentRefund and rejectPaymentRefund really do in that case.
const risks = [
  "approve",
  "refundApprove",
  "refundFirst",
  "refundSecond",
  "refundOffline",
  "money",
  "gone",
  "access",
  "public",
  "reject",
  "refundReject",
] as const;
export type Risk = (typeof risks)[number];

type Kind = { risk?: Risk; undo?: false };

// Money: credit, refunds, top-ups, prices, rates, subscriptions, redeem codes, merchants, plans, tiers, the operations
// agent's money caps and counters. Access: roles, credentials, keys, sign-in, call limits. Gone: stopped or removed things. Public: what every user sees.
// undo: false is the design's eight changes that nothing can take back: remove an upstream account, retire a source
// class, revoke a credential, disable a redeem code, remove a third-party login, withdraw an announcement, a refund, a
// credit grant.
const kinds: Record<string, Kind> = {
  "credit-grant": { risk: "money", undo: false },
  "subscription-grant": { risk: "money" },
  "subscription-refund-request": { risk: "money", undo: false },
  "subscription-refund-approve": { risk: "approve", undo: false },
  "approve-refund": { risk: "refundApprove", undo: false },
  "reject-refund": { risk: "refundReject", undo: false },
  "approve-operations-approval": { risk: "approve" },
  "reject-operations-approval": { risk: "reject" },
  merchant: { risk: "money" },
  "merchant-new": { risk: "money" },
  "merchant-disable": { risk: "money" },
  "tier-create": { risk: "money" },
  "tier-name": { risk: "money" },
  "tier-state": { risk: "money" },
  "tier-default": { risk: "money" },
  "tier-markup": { risk: "money" },
  "account-tier": { risk: "money" },
  "subscription-plan": { risk: "money" },
  "create-redeem-codes": { risk: "money" },
  "disable-redeem-code": { risk: "money", undo: false },
  "model-price": { risk: "money" },
  "model-price-source": { risk: "money" },
  "price-publication": { risk: "money" },
  "price-publication-policy": { risk: "money" },
  "pricing-rule": { risk: "money" },
  "exchange-rate": { risk: "money" },
  "ops-envelope": { risk: "money" },
  "ops-cap": { risk: "money" },
  "ops-cap-repair": { risk: "money" },
  "supplier-base-price": { risk: "money" },
  "supplier-base-price-clear": { risk: "money" },
  "supplier-cost-ratio": { risk: "money" },
  "platform-grant": { risk: "access" },
  "account-sign-in": { risk: "access" },
  "users-sign-in-bulk": { risk: "access" },
  "site-oauth-provider": { risk: "access" },
  "operations-credential": { risk: "access" },
  "operations-credential-rotate": { risk: "access" },
  "rotate-alert-channel-secret": { risk: "access" },
  "key-limits": { risk: "access" },
  "workspace-limit": { risk: "access" },
  "rate-limit": { risk: "access" },
  "routing-limits": { risk: "access" },
  "file-parser-settings": { risk: "access" },
  "routing-suspension": { risk: "access" },
  "supplier-login": { risk: "access" },
  "supplier-keys": { risk: "access" },
  "supplier-credential-limits": { risk: "access" },
  "cloud-credential": { risk: "access" },
  "operations-credential-revoke": { risk: "gone", undo: false },
  "revoke-registration-code": { risk: "gone" },
  "site-oauth-provider-remove": { risk: "gone", undo: false },
  "source-class-retire": { risk: "gone", undo: false },
  "announcement-withdraw": { risk: "gone", undo: false },
  "egress-proxy-remove": { risk: "gone" },
  "routing-preset-disable": { risk: "gone" },
  "ops-agent-stop": { risk: "gone" },
  "supplier-remove": { risk: "gone", undo: false },
  "credential-remove": { risk: "gone" },
  "credentials-purge": { risk: "gone" },
  "announcement-publish": { risk: "public" },
  "legal-document-publish": { risk: "public" },
  "site-logo": { risk: "public" },
  "create-registration-code": { risk: "access" },
  "search-settings": { risk: "access" },
  "supplier-connect": { risk: "access" },
  "site-logo-clear": { risk: "public" },
  // Of no risk of their own; a dangerous or name-confirmed one is still a removal (riskOf). Listed so that a dialog
  // that is new, or renamed, fails change-risk.test.ts until someone has said what it risks.
  "account-suspension": {},
  "merchant-test": {},
  "routing-default": {},
  "search-settings-test": {},
  "operations-targets": {},
  "egress-proxy-create": {},
  "egress-proxy": {},
  "model-spec": {},
  "model-names": {},
  "model-status": {},
  "model-draft": {},
  "model-family": {},
  "model-import": {},
  "investigate-payment-discrepancy": {},
  "alert-channel-add": {},
  "alert-configuration": {},
  "test-alert-channel": {},
  "resolve-alert": {},
  "mail-settings-test": {},
  "routing-preset-order": {},
  "supplier-type": {},
  "credential-enabled": {},
  "credential-test": {},
  "credentials-test": {},
  "supplier-status": {},
  "supplier-endpoint-quantization": {},
  "supplier-unit": {},
  "supplier-bind": {},
  "supplier-endpoint-enabled": {},
  "endpoints-on": {},
  "supplier-credential-egress": {},
  "endpoint-test": {},
  "inbox-ignore": {},
  "intake-rule": {},
  "family-listing": {},
  mapping: {},
  "group-connect": {},
  "group-pause": {},
  "groups-on": {},
  "groups-off": {},
  "supplier-sync": {},
  "suppliers-sync": {},
  "model-author": {},
  "source-class": {},
  "routing-preset": {},
  "suppliers-test": {},
  "suppliers-pause": {},
  "file-parser-settings-test": {},
};

export const kindNames = Object.keys(kinds);

const kindOf = (operation: string): Kind | undefined => kinds[operation.split(":")[0] ?? ""];

// riskOf is the risk a dialog names: the page's own, else its kind's, else, as the design does, a change that asks for a
// name to be typed or is marked dangerous is a removal.
export function riskOf(operation: string, own: { risk?: Risk; danger?: boolean; confirm?: string }): Risk | undefined {
  return own.risk ?? kindOf(operation)?.risk ?? (own.danger || own.confirm !== undefined ? "gone" : undefined);
}

export const keepsNoUndo = (operation: string) => kindOf(operation)?.undo === false;

// strongest is the risk of several changes made together, as a settings submit's: the first in the design's order.
export const strongest = (of: readonly (Risk | undefined)[]): Risk | undefined =>
  risks.find((risk) => of.includes(risk));
