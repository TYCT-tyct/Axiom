import { expect, type Page, test } from "@playwright/test";
import { mockAdmin } from "./admin-api.ts";
import { uuid } from "./admin-data.ts";
import { close, dialog, done, open, reviewButton, send, unfold } from "./admin-page.ts";
import { acct } from "./admin-scenes.ts";
import { siteExtrasOf } from "./admin-site-api.ts";
import { apps } from "./apps.ts";
import { signedInAs } from "./mock-auth.ts";
import { words, zhText } from "./words.ts";

test.use({ baseURL: apps[2].url, timezoneId: "Asia/Shanghai" });

const press = (page: Page, key: string, nth = 0) => page.getByRole("button", { name: words(key) }).nth(nth);

test.describe("site brand, workspace and login limits", () => {
  // A select without the browser's look draws its words at the top of its content box, where a text field centres
  // them: the box must be one line tall inside its padding, or the words sit against the top edge.
  // The box is 36px tall, and 44px on a phone, so both are checked.
  for (const width of [1440, 390]) {
    test(`a setting's select centres its words in its box at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "/settings/site");
      const select = page.getByLabel(words("setting.site.billing"));
      await expect(select).toBeVisible();
      const fit = await select.evaluate((element) => {
        const style = getComputedStyle(element);
        const content =
          element.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
        return { content, line: Number.parseFloat(style.lineHeight) };
      });
      expect(Math.abs(fit.content - fit.line)).toBeLessThanOrEqual(1);
    });
  }

  test("site brand previews light/dark accents with contrast, saves a new hex and clears to default", async ({
    page,
  }) => {
    const state = await open(page, "/settings/site");
    const color = page.getByLabel(words("setting.site.color"));
    await expect(color).toHaveValue("#2563eb");
    await expect(page.getByText(zhText("settings.brand.light")).first()).toBeVisible();
    await expect(page.getByText(zhText("settings.brand.dark")).first()).toBeVisible();

    // Text that is no colour is marked and cannot be submitted.
    await color.fill("not-a-color");
    await expect(page.getByRole("status").filter({ hasText: words("drafts.invalid_other") })).toBeVisible();
    await expect(reviewButton(page)).toBeDisabled();

    // Extreme yellow triggers automatic contrast correction while keeping live WCAG contrast ratios visible.
    await color.fill("#FFFF00");
    await expect(page.getByText(/文字对比度 \d+\.\d+:1/)).toHaveCount(2);
    await expect(page.getByText(zhText("settings.brand.adjusted"))).toBeVisible();
    await reviewButton(page).click();
    await expect(dialog(page).locator("ins")).toHaveText("#FFFF00");
    await send(page);
    await expect(page.getByText(words("drafts.submitted_other"))).toBeVisible();
    expect(siteExtrasOf(state).brand).toEqual({ brand_color: "#ffff00" });

    await color.fill("");
    await reviewButton(page).click();
    await send(page, "return to default palette");
    await expect(page.getByText(words("drafts.submitted_other"))).toBeVisible();
    expect(siteExtrasOf(state).brand).toEqual({});
  });

  test("site workspace limit and login limits validate bounds and save with a reason", async ({ page }) => {
    const state = await open(page, "/settings/limits");
    const review = reviewButton(page);
    await unfold(page);

    const workspaces = page.getByLabel(words("setting.limits.maxWorkspaces"));
    await workspaces.fill("2000");
    await expect(page.getByRole("status").filter({ hasText: words("drafts.invalid_other") })).toBeVisible();
    await expect(review).toBeDisabled();
    await workspaces.fill("80");
    await review.click();
    await send(page);
    await expect(page.getByText(words("drafts.submitted_other"))).toBeVisible();
    expect(siteExtrasOf(state).workspaceLimit).toEqual({ max_workspaces: 80, effective: 80 });

    await page.goto("/settings/sessions");
    await unfold(page);
    const challenge = page.getByLabel(words("setting.session.challenge"));
    await challenge.fill("200");
    await expect(page.getByRole("status").filter({ hasText: words("drafts.invalid_other") })).toBeVisible();
    await challenge.fill("8");
    await page.getByLabel(words("setting.session.ipBurst")).fill("");
    await review.click();
    await send(page);
    await expect(page.getByText(words("drafts.submitted_other"))).toBeVisible();
    expect(siteExtrasOf(state).loginLimits.limits).toEqual({ challenge_code_attempts: 8 });
  });

  test("an older node without brand, workspace limit or login limits leaves the rest of settings working", async ({
    page,
  }) => {
    const state = await mockAdmin(page);
    signedInAs(state, "mfa");
    for (const path of ["brand", "workspace-limit", "login-limits"]) {
      await page.route(`**/api/admin/v1/sites/*/${path}`, (route) =>
        route.fulfill({ status: 404, json: { error: { code: "not_found", message: "not found" } } }),
      );
    }
    await page.goto("/settings/site");
    await expect(page.getByLabel(words("setting.site.name"))).toBeVisible();
    await expect(page.getByLabel(words("setting.site.color"))).toHaveCount(0);
    await page.goto("/settings/limits");
    await expect(page.getByLabel(words("setting.limits.maxKeys"))).toBeVisible();
    await expect(page.getByLabel(words("setting.limits.maxWorkspaces"))).toHaveCount(0);
    await page.goto("/settings/sessions");
    await unfold(page);
    await expect(page.getByLabel(words("setting.session.consoleIdle"))).toBeVisible();
    await expect(page.getByLabel(words("setting.session.ipBurst"))).toHaveCount(0);
  });

  test("an account's workspace limit can be overridden and cleared back to the site limit", async ({ page }) => {
    // The account's drawer has the three limits, each with its change; the workspaces' is the third.
    const state = await open(page, `/accounts/${acct(1)}`);
    const edit = page.getByRole("button", { name: zhText("users.account.editLimit") }).nth(2);
    await edit.click();
    await dialog(page).getByLabel(words("settings.workspaceLimit.field")).fill("12");
    await send(page, "raise workspace limit");
    await expect(done(page)).toBeVisible();
    expect(state.accounts.get(acct(1))?.workspace_limit).toEqual({ max_workspaces: 12, effective: 12 });
    await close(page);

    await edit.click();
    await dialog(page).getByLabel(words("settings.workspaceLimit.field")).fill("");
    await send(page, "inherit site limit");
    await expect(done(page)).toBeVisible();
    expect(state.accounts.get(acct(1))?.workspace_limit).toEqual({ effective: 25 });
    await close(page);
  });

  test("an operator without sites.manage sees an account's workspace limit read-only", async ({ page }) => {
    const state = await mockAdmin(page);
    state.permissions = ["users.view"];
    signedInAs(state, "mfa");
    await page.goto(`/accounts/${acct(1)}`);
    await expect(page.getByRole("dialog").getByText(zhText("settings.workspaceLimit.field"))).toBeVisible();
    await expect(page.getByRole("button", { name: zhText("users.account.editLimit") })).toHaveCount(0);
  });
});

// An endpoint of the open channel's models tab, opened in its drawer from the row of its name and group.
async function openEndpoint(page: Page, name: string, group: string) {
  await page
    .getByRole("row")
    .filter({ hasText: name })
    .filter({ hasText: group })
    .getByText(name, { exact: true })
    .click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

test.describe("supplier endpoint toggle and credential limits", () => {
  test("disabling and enabling an endpoint updates routing state through ChangeDialog", async ({ page }) => {
    const state = await open(page, `/suppliers/${uuid(2, 1)}?tab=models`);
    await openEndpoint(page, "gpt-test-mini", "Maple");
    await press(page, "upstream.endpoint.disable").click();
    await send(page, "temporarily take endpoint out of rotation");
    await expect(done(page)).toBeVisible();
    expect(state.suppliers[0]?.endpoints[1]?.enabled).toBe(false);
    await close(page);

    await press(page, "upstream.endpoint.enable").click();
    await send(page, "return endpoint after upstream fix");
    await expect(done(page)).toBeVisible();
    expect(state.suppliers[0]?.endpoints[1]?.enabled).toBe(true);
    await close(page);
  });

  test("a relay model with no published price is put on sale at the official base price, then cleared", async ({
    page,
  }) => {
    const state = await mockAdmin(page, "usual");
    signedInAs(state, "mfa");
    const detail = state.suppliers[1];
    const endpoint = detail?.endpoints.find((one) => one.upstream_name === "unpriced-model");
    if (!detail?.groups[0] || !endpoint) throw new Error("the usual data has supplier 2's unpriced endpoint");
    detail.supplier.unit_value = "1";
    detail.groups[0].ratio = "1.5";
    endpoint.model_id = uuid(5, 1);
    endpoint.cost_reason = "unpriced";
    await page.goto(`/suppliers/${uuid(2, 2)}?tab=models`);
    const row = page.getByRole("row").filter({ hasText: "unpriced-model" });
    await expect(row).toContainText(zhText("upstream.names.states.listedOff"));

    await openEndpoint(page, "unpriced-model", "Maple 2");
    await press(page, "upstream.basePrice.open").click();
    // the official price is the default (input 3 per million tokens); the cost is the server's, said as a formula
    await expect(dialog(page).getByText("3", { exact: true })).toBeVisible();
    await expect(dialog(page)).toContainText(zhText("upstream.basePrice.formula"));
    await send(page, "the supplier publishes no price");
    await expect(done(page)).toBeVisible();
    expect(endpoint.cost_state).toBe("known");
    await close(page);
    await expect(row).toContainText(zhText("upstream.names.states.inRoute"));

    // the price lines are the server's figure: the base times the group ratio 1.5
    await expect(page.getByText(zhText("upstream.endpoint.sources.confirmed"))).toBeVisible();
    await expect(page.getByText("4.5 USD")).toBeVisible();
    await press(page, "upstream.basePrice.clear").click();
    await send(page, "the supplier published its price");
    await expect(done(page)).toBeVisible();
    await expect(dialog(page)).toContainText(zhText("upstream.basePrice.cleared"));
    expect(endpoint.cost_state).toBe("unknown");
  });

  test("a new-api relay is offered a base only where it publishes no price, for the model the dialog showed", async ({
    page,
  }) => {
    const state = await mockAdmin(page, "usual");
    signedInAs(state, "mfa");
    const newapi = state.suppliers[0];
    const unpriced = newapi?.endpoints.find((one) => one.upstream_name === "unpriced-model");
    const unexpressible = newapi?.endpoints.find((one) => one.upstream_name === "rate-limited-model");
    if (!newapi || !unpriced || !unexpressible) throw new Error("the usual data has supplier 1's endpoints");
    // settled in US dollars, so the catalog's official price is the default
    Object.assign(newapi.supplier, { unit_value: "1", settlement_currency: "USD" });
    Object.assign(unpriced, { model_id: uuid(5, 1), cost_reason: "unpriced" });
    Object.assign(unexpressible, { cost_state: "unknown", cost_reason: "unexpressible" });
    // the model's reference price was entered by hand, and the dialog says so rather than calling it official
    const reference = state.models.find((one) => one.id === uuid(5, 1))?.prices[0];
    if (!reference) throw new Error("the usual data prices model 1");
    reference.source = "manual";
    await page.goto(`/suppliers/${uuid(2, 1)}?tab=models`);
    await expect(page.getByRole("row").filter({ hasText: "rate-limited-model" })).toContainText(
      zhText("upstream.names.states.listedOff"),
    );
    // the price it cannot express has no base to offer; the one it does not publish has
    await openEndpoint(page, "rate-limited-model", "Maple");
    await expect(page.getByText(zhText("upstream.endpoint.noCost"))).toBeVisible();
    await expect(press(page, "upstream.basePrice.open")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openEndpoint(page, "unpriced-model", "Maple");
    const offer = press(page, "upstream.basePrice.open");
    await offer.click();
    await expect(dialog(page)).toContainText(`（${zhText("models.source.manual")}）`);
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().includes("/base-prices"),
    );
    await send(page, "the new-api relay hides this price");
    expect((await sent).postDataJSON().items).toEqual([
      { group_id: unpriced.group_id, upstream_name: "unpriced-model", model_id: uuid(5, 1) },
    ]);
    await expect(done(page)).toBeVisible();
    expect(unpriced.cost_state).toBe("known");
  });

  test("credential concurrency and RPM ceiling validate bounds, save and clear RPM", async ({ page }) => {
    const state = await open(page, `/suppliers/${uuid(2, 1)}?tab=keys`);
    // the key's drawer holds its limits
    await page.getByRole("button", { name: "key-1-a" }).click();
    await expect(page.getByText(/ \/ 600$/).first()).toBeVisible();
    await press(page, "upstream.credential.limits").click();
    await dialog(page).getByLabel(words("suppliers.credentials.concurrency")).fill("0");
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("suppliers.credentialLimits.invalidConcurrency"));

    await dialog(page).getByLabel(words("suppliers.credentials.concurrency")).fill("16");
    await dialog(page).getByLabel(words("suppliers.credentials.rpm")).fill("1200");
    await dialog(page).locator("button[type=submit]").click();
    await expect(done(page)).toBeVisible();
    expect(state.suppliers[0]?.credentials[0]).toMatchObject({ max_concurrency: 16, requests_per_minute: 1200 });
    await close(page);
    await expect(page.getByText(/ \/ 1200$/).first()).toBeVisible();

    await press(page, "upstream.credential.limits").click();
    await dialog(page).getByLabel(words("suppliers.credentials.rpm")).fill("");
    await send(page, "remove rpm ceiling");
    await expect(done(page)).toBeVisible();
    expect(state.suppliers[0]?.credentials[0]?.requests_per_minute).toBeUndefined();
    await close(page);
    await expect(page.getByText(new RegExp(` / ${zhText("upstream.credential.noCeiling")}$`)).first()).toBeVisible();
  });
});
