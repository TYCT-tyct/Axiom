import type { Page, Route } from "@playwright/test";
import { mockAdmin } from "./admin-api.ts";
import { uuid } from "./admin-data.ts";
import { reviewButton, unfold } from "./admin-page.ts";
import { adminUrl } from "./apps.ts";
import type { MockData } from "./mock.ts";
import { signedInAs } from "./mock-auth.ts";
import { pageHeading } from "./page-heading.ts";
import { type Scene, type Suite, dialogScene as scene } from "./scene.ts";
import { words } from "./words.ts";

// The screens of the admin M1, each reached the way an operator reaches it.

export const acct = (n: number) => `acct_${String(n).padStart(26, "0")}`;

async function goto(page: Page, path: string) {
  await page.goto(adminUrl(path));
  await pageHeading(page);
}

const press = (page: Page, name: string, nth = 0) =>
  page
    .getByRole("button", { name: words(name) })
    .nth(nth)
    .click();

const view = (name: string, path: string, signedIn = true): Scene => ({
  name,
  signedIn,
  open: (p) => goto(p, path),
});

// A settings page with its groups' rows unfolded, as the rows are what the worst case and the width checks are for. A page
// that has no group to unfold (an empty or failed one) is shown as it is.
const unfolded = (name: string, path: string): Scene => ({
  name,
  signedIn: true,
  open: async (p) => {
    await goto(p, path);
    await unfold(p, 3000).catch(() => undefined);
  },
});

// A screen whose dialog opens after buttons are pressed on the page.
const dialog = (name: string, path: string, ...buttons: string[]): Scene =>
  scene(
    name,
    (p) => goto(p, path),
    async (p) => {
      for (const button of buttons) {
        await press(p, button);
      }
    },
  );

// Click the first visible cell of a loaded, interactive row. The phone hides some leading columns.
const inDrawer = (name: string, path: string, ...buttons: string[]): Scene =>
  scene(
    name,
    (p) => goto(p, path),
    async (p) => {
      await p.locator('tbody tr[tabindex="0"]').first().getByRole("cell").first().click();
      for (const button of buttons) {
        await p
          .getByRole("button", { name: new RegExp(words(button).source.slice(2, -2)) })
          .first()
          .click();
      }
    },
  );

// The routing presets page with the platform's switch in a given state whatever the data set says (the worst set has it
// on), so the suspended page and each of its two dialogs are in every width, scheme and language. The dialogs that
// change presets open with it off: while it is on their buttons are disabled.
async function routingPage(p: Page, suspended: boolean, tab: "presets" | "defaults" = "presets") {
  await p.route("**/api/admin/v1/settings/routing-suspension", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: suspended ? { suspended, since: "2026-11-01T08:00:00Z" } : { suspended } })
      : route.fallback(),
  );
  await goto(p, `routing?tab=${tab}`);
}

const routingSuspended: Scene = { name: "routing-suspended", signedIn: true, open: (p) => routingPage(p, true) };
// The routing defaults page with one of its rows changed and the submit dialog open: what the old dialogs of the
// default, the switch and the limits were.
const routingRows = (name: string, suspended: boolean, change: (p: Page) => Promise<void>) =>
  scene(
    name,
    (p) => routingPage(p, suspended, "defaults"),
    async (p) => {
      await change(p);
      await reviewButton(p).click();
    },
  );

// The platform default has bound keys in both fixtures, so its disable dialog shows the impact.
const routingPreset = (name: string, ...buttons: string[]) =>
  scene(
    name,
    (p) => routingPage(p, false),
    async (p) => {
      await p
        .getByRole("row")
        .filter({ has: p.getByText(words("reminder.platformDefault")) })
        .press("Enter");
      for (const button of buttons) {
        await press(p, button);
      }
    },
  );

const audienceScenes = (["tier", "account"] as const).map((kind) =>
  scene(
    `rule-${kind}`,
    (p) => goto(p, "pricing?tab=rules"),
    async (p) => {
      await press(p, "pricing.rule.new");
      await p.getByRole("dialog").locator("select[name=audience_kind]").selectOption(kind);
    },
  ),
);

const pricingPreview: Scene = {
  name: "pricing-preview",
  signedIn: true,
  open: async (p) => {
    await goto(p, "pricing?tab=rules");
    await press(p, "pricing.preview.open");
    await press(p, "pricing.preview.run");
    await p.getByRole("table", { name: words("pricing.preview.title") }).waitFor();
  },
};

const supplier = (n: number, tab?: string) => `suppliers/${uuid(2, n)}${tab ? `?tab=${tab}` : ""}`;

// A channel's first endpoint, opened in its drawer from its row on the models tab (the row's own button, which is its
// name).
const openListed = (p: Page) => p.locator("tbody tr").first().getByRole("button").first().click();

// A dialog opened from a channel's first endpoint, in its drawer.
const endpointDialog = (name: string, n: number, button: string) =>
  scene(
    name,
    (p) => goto(p, supplier(n, "models")),
    async (p) => {
      await openListed(p);
      await press(p, button);
    },
  );
const model = (n: number) => `models?model=${uuid(5, n)}`;

// The connect dialog's second step: an address the probe recognises.
const connectDetails = scene(
  "supplier-connect-details",
  (p) => goto(p, "suppliers"),
  async (p) => {
    await press(p, "upstream.add");
    await p
      .getByRole("dialog")
      .getByRole("button", {
        name: new RegExp(words("upstream.wizard.way.relay.title").source.replace(/\$$/, "")),
      })
      .click();
    await p.getByRole("dialog").locator("input[name=origin]").fill("https://api.example.cn");
    await p.getByRole("dialog").locator("button[type=submit]").click();
    await p.getByRole("dialog").locator("input[name=upstream_account]").waitFor();
  },
);

// An endpoint test that has answered, for the first endpoint: with the usual data the mock fails it (a cause to show),
// with the worst it passes it under a 200-character upstream name (admin-data.ts, admin-supply.ts).
const testResult = scene(
  "supplier-test-result",
  (p) => goto(p, supplier(1, "models")),
  async (p) => {
    await openListed(p);
    await press(p, "upstream.endpoint.test");
    const form = p.getByRole("dialog").last();
    await form.getByLabel(words("change.reasonRequired")).fill("check the endpoint after the key rotation");
    await form.locator("button[type=submit]").click();
    await form.getByText(words("suppliers.test.total")).waitFor();
  },
);

// A change dialog after an answer that did not settle the change: the server's answer to the first send is replaced, so
// the dialog shows what it does next (change.tsx).
const unsettled = (name: string, path: string, open: string, fill: (p: Page) => Promise<unknown>, answer: Answer) =>
  scene(
    name,
    (p) => goto(p, path),
    async (p) => {
      await press(p, open);
      const form = p.getByRole("dialog");
      await fill(p);
      await form.getByLabel(words("change.reasonRequired")).fill("because the owner asked");
      await p.route(`**${answer.path}`, (route) => answer.reply(route), { times: 1 });
      await form.locator("button[type=submit]").click();
      await form
        .getByRole("alert")
        .getByText(words(`change.${answer.state}`))
        .waitFor();
    },
  );

type Answer = { path: string; state: string; reply: (route: Route) => Promise<void> };
const refused = (code: string) => (route: Route) =>
  route.fulfill({ status: 409, json: { error: { code, message: code } } });
const amount = (p: Page) => p.getByRole("dialog").getByLabel(words("users.credit.amount")).fill("2.5");
const grant = (state: string, reply: Answer["reply"]) => ({ path: "/credit-grants", state, reply });

const rateLimit: Scene = {
  name: "rate-limits",
  signedIn: true,
  open: async (p) => {
    await goto(p, "rate-limits");
    await p.getByLabel(words("rateLimits.target")).selectOption("account");
    await p.getByLabel(words("rateLimits.id")).fill(acct(1));
    await press(p, "rateLimits.lookup");
    await p.getByRole("heading", { name: words("rateLimits.allowance") }).waitFor();
  },
};

const scenes: Scene[] = [
  view("sign-in", "sign-in", false),
  view("home", ""),
  view("users", "users"),
  view("user-accounts", "users/accounts"),
  view("user-roles", "users/roles"),
  view("user-tiers", "users/tiers"),
  view("order-cash", "orders/cash"),
  view("order-batches", "orders/batches"),
  view("order-refunds", "orders/refunds"),
  view("model-authors", "models?tab=authors"),
  view("orders", "orders"),
  view("redeem-codes", "redeem-codes"),
  view("account", `accounts/${acct(1)}`),
  view("calls", "calls"),
  inDrawer("call", "calls"),
  view("audit", "audit"),
  inDrawer("audit-entry", "audit"),
  view("plugins", "plugins"),
  view("plugins-web", "plugins/web"),
  view("plugins-file", "plugins/file"),
  view("me", "me"),
  view("suppliers", "suppliers"),
  view("supplier", supplier(1)),
  view("supplier-setup", supplier(2)),
  view("supplier-attention", supplier(3)),
  view("upstream-inbox", "suppliers?tab=inbox"),
  view("upstream-keys", "suppliers?tab=keys"),
  view("supplier-models", supplier(1, "models")),
  view("supplier-keys", supplier(1, "keys")),
  view("supplier-sync", supplier(1, "sync")),
  view("supplier-settings", supplier(1, "settings")),
  view("models", "models"),
  view("model", model(1)),
  view("model-draft", model(3)),
  view("pricing", "pricing"),
  view("pricing-rules", "pricing?tab=rules"),
  view("pricing-policy", "pricing?tab=policy"),
  view("exchange-rates", "pricing?tab=rates"),
  dialog("exchange-rate-history", "pricing?tab=rates", "exchangeRates.history"),
  view("payment-discrepancies", "orders/discrepancies"),
  inDrawer("payment-discrepancy", "orders/discrepancies"),
  inDrawer("platform-grant", "users/roles", "platformGrants.revoke"),
  view("subscriptions", "subscriptions"),
  inDrawer("subscription", "subscriptions"),
  pricingPreview,
  ...audienceScenes,
  view("subscription-plans", "subscriptions/plans"),
  dialog("subscription-plan-new", "subscriptions/plans", "subscriptions.new"),
  dialog("subscription-plan-edit", "subscriptions/plans", "subscriptions.editNamed"),
  view("settings", "settings/site"),
  view("settings-sign-in", "settings/sign-in"),
  unfolded("settings-registration", "settings/registration"),
  view("settings-registration-folded", "settings/registration"),
  view("settings-limits-folded", "settings/limits"),
  view("alert-configuration-folded", "alert-configuration"),
  view("settings-agent-folded", "settings/agent"),
  view("settings-sessions-folded", "settings/sessions"),
  view("settings-gateway-folded", "settings/gateway"),
  unfolded("settings-sessions", "settings/sessions"),
  unfolded("settings-limits", "settings/limits"),
  view("settings-payments", "settings/payments"),
  view("settings-mail", "settings/mail"),
  unfolded("settings-gateway", "settings/gateway"),
  view("monitor", "monitor"),
  view("alert-events", "alert-events"),
  unfolded("alert-configuration", "alert-configuration"),
  view("announcements", "announcements"),
  view("legal-documents", "legal-documents"),
  rateLimit,
  view("routing", "routing"),
  view("routing-presets", "routing?tab=presets"),
  view("routing-source-classes", "routing?tab=sources"),
  view("routing-defaults", "routing?tab=defaults"),
  scene(
    "routing-preset-create",
    (p) => routingPage(p, false),
    // One 新建预设 button; the dialog chooses the scope, as the board's does.
    (p) => press(p, "routingPresets.newPreset"),
  ),
  routingPreset("routing-preset"),
  routingPreset("routing-preset-edit", "routingPresets.order.rules"),
  routingRows("routing-default", false, async (p) => {
    // Both fixtures have a saved site default. Inherit from the platform to create a draft in either: the row's picker
    // is a menu button named by the preset it shows.
    await p
      .locator("[class~='qrow']")
      .filter({ hasText: new RegExp(words("setting.routing.siteDefault").source.slice(2, -2)) })
      .locator("[aria-haspopup='menu']")
      .click();
    await p.getByRole("menuitemradio", { name: words("routingPresets.defaults.none.site") }).click();
  }),
  routingPreset("routing-preset-disable", "routingPresets.disable"),
  routingRows("routing-limits", false, (p) => p.getByLabel(words("setting.routing.kept")).fill("60")),
  routingSuspended,
  routingRows("routing-suspend", false, (p) =>
    p.getByRole("switch", { name: words("setting.routing.paused") }).click(),
  ),
  routingRows("routing-resume", true, (p) => p.getByRole("switch", { name: words("setting.routing.paused") }).click()),
  dialog("credit", `accounts/${acct(1)}`, "users.credit.open"),
  view("approvals", "approvals"),
  // The first approval is a credit grant with its caps, the third a sale price with its envelope (admin-operations.ts).
  view("approval", `approvals/${uuid(17, 1)}`),
  view("approval-price", `approvals/${uuid(17, 3)}`),
  dialog("approval-approve", `approvals/${uuid(17, 1)}`, "approvals.approve"),
  dialog("approval-reject", `approvals/${uuid(17, 1)}`, "approvals.reject"),
  unfolded("settings-agent", "settings/agent"),
  dialog("operations-credential-new", "settings/agent", "operations.credentials.new"),
  dialog("operations-credential-rotate", "settings/agent", "operations.credentials.rotateNamed"),
  dialog("operations-credential-revoke", "settings/agent", "operations.credentials.revokeNamed"),
  dialog("operations-cap-edit", "settings/agent", "operations.limits.cap.editNamed"),
  dialog("operations-agent-stop", "settings/agent", "operations.limits.stop.open"),
  inDrawer("refund-approve", "orders/refunds", "orders.refund.approve"),
  inDrawer("refund-reject", "orders/refunds", "orders.refund.reject"),
  dialog("account-suspend", `accounts/${acct(1)}`, "users.account.suspend"),
  dialog("account-sign-in", `accounts/${acct(1)}`, "users.account.disableSignIn"),
  dialog("account-tier", `accounts/${acct(1)}`, "users.account.changeTier"),
  dialog("account-subscription-grant", `accounts/${acct(1)}`, "subscriptions.account.grant"),
  inDrawer("account-subscription-refund", "subscriptions", "subscriptions.account.refundRequest"),
  inDrawer("account-subscription-refund-approve", "subscriptions", "subscriptions.account.refundApprove"),
  scene(
    "account-workspace-limit",
    (p) => goto(p, `accounts/${acct(1)}`),
    (p) =>
      p
        .getByRole("button", { name: words("users.account.editLimit") })
        .nth(2)
        .click(),
  ),
  dialog("supplier-connect", "suppliers", "upstream.add"),
  connectDetails,
  // The unit's button reads 确认单位 until the unit is set (the usual set's second supplier) and 重新确认 after (the
  // worst set's).
  scene(
    "supplier-unit",
    (p) => goto(p, supplier(2, "settings")),
    (p) =>
      p
        .getByRole("button", {
          name: new RegExp(`${words("suppliers.unit.open").source}|${words("upstream.settings.unitAgain").source}`),
        })
        .first()
        .click(),
  ),
  dialog("supplier-login", supplier(1, "settings"), "suppliers.login.open"),
  dialog("supplier-remove", supplier(4, "settings"), "suppliers.remove.open"),
  dialog("supplier-pause", supplier(2), "upstream.detail.pause"),
  dialog("supplier-bind", supplier(1, "keys"), "suppliers.bind.action"),
  dialog("supplier-test-all", supplier(1, "keys"), "upstream.keys.testAll"),
  endpointDialog("supplier-endpoint-disable", 1, "upstream.endpoint.disable"),
  endpointDialog("supplier-test", 1, "upstream.endpoint.test"),
  testResult,
  dialog("mapping", "suppliers?tab=inbox", "upstream.inbox.item.unknown_model.act"),
  dialog("model-draft-new", "models", "models.draft.open"),
  dialog("author", "models?tab=authors", "models.authors.add"),
  dialog("model-spec", model(1), "models.spec.edit"),
  dialog("model-name", model(1), "models.names.add"),
  dialog("model-list", model(3), "models.status.listed.action"),
  dialog("model-retire", model(1), "models.status.retired.action"),
  dialog("price-publish", model(1), "models.prices.publish"),
  dialog("price-source", model(1), "models.prices.changeSource"),
  dialog("rule-new", "pricing?tab=rules", "pricing.rule.new"),
  dialog("targets", "", "overview.targets.edit"),
  unsettled(
    "change-unknown",
    `accounts/${acct(1)}`,
    "users.credit.open",
    amount,
    grant("unknown", (r) => r.abort()),
  ),
  unsettled(
    "change-reused",
    `accounts/${acct(1)}`,
    "users.credit.open",
    amount,
    grant("reused", refused("idempotency_key_reused")),
  ),
  unsettled("change-stale", model(1), "models.spec.edit", async () => {}, {
    path: "/spec",
    state: "stale",
    reply: refused("stale_revision"),
  }),
];

// A pending second step and a password that still needs a factor are signed out in the API's eyes, each in its own state.
const pending: Scene = { name: "mfa", signedIn: false, open: (p) => goto(p, "mfa") };
const enroll: Scene = { name: "enroll", signedIn: false, open: (p) => goto(p, "enroll") };

// prepare mocks the API for a scene on a page: with the data the scene is shown with, and the session it needs.
async function prepare(p: Page, sceneToShow: Scene, data: MockData = "usual") {
  const state = await mockAdmin(p, data);
  if (sceneToShow.name === "mfa") {
    state.level = "pending_mfa";
    state.csrf = "csrf-0";
  } else if (sceneToShow.name === "enroll") {
    signedInAs(state, "password");
  } else if (sceneToShow.signedIn) {
    signedInAs(state, "mfa");
  }
  return state;
}

export const adminSuite: Suite = {
  app: "admin",
  scenes: [...scenes, pending, enroll],
  prepare,
  brands: ["sign-in", "users", "suppliers", "supplier-connect"],
};
