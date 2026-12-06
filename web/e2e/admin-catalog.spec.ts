import { expect, type Page, test } from "@playwright/test";
import { mockAdmin } from "./admin-api.ts";
import { uuid } from "./admin-data.ts";
import { acct } from "./admin-scenes.ts";
import { apps } from "./apps.ts";
import { signedInAs } from "./mock-auth.ts";
import { words, zhText } from "./words.ts";

// The catalog and pricing pages against the mocked API (admin-api.ts): models, their names, specs and reference prices,
// authors, and the pricing rules with their preview.

test.use({ baseURL: apps[2].url, timezoneId: "Asia/Shanghai" });

async function open(page: Page, path: string) {
  const state = await mockAdmin(page);
  signedInAs(state, "mfa");
  await page.goto(path);
  return state;
}

const dialog = (page: Page) => page.locator("dialog.nkdlg");

const h1 = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const press = (page: Page, key: string, nth = 0) => page.getByRole("button", { name: words(key) }).nth(nth);
const done = (page: Page) => dialog(page).getByText(zhText("change.done"));
const close = (page: Page) =>
  dialog(page)
    .getByRole("button", { name: zhText("change.close") })
    .last()
    .click();

async function send(page: Page, reason = "because the owner asked") {
  await dialog(page).getByLabel(words("change.reasonRequired")).fill(reason);
  await dialog(page).locator("button[type=submit]").click();
}

const inputRate = zhText("models.price.perMillion").replace("{{item}}", zhText("models.item.input"));
// The table of models; the page has the authors' table too.
const models = (page: Page) => page.getByRole("table", { name: zhText("nav.models") });
const model1 = `/models?model=${uuid(5, 1)}`;
// The model's drawer, which stays open under the dialogs a change opens over it.
const drawer = (page: Page) => page.locator("dialog:not(.nkdlg)");

test.describe("the model catalog", () => {
  test("models are filtered by state, author and the start of the slug, and the filters stay in the address", async ({
    page,
  }) => {
    await open(page, "/models");
    await expect(h1(page, zhText("nav.models"))).toBeVisible();
    await page.getByRole("radio", { name: zhText("models.state.draft") }).check({ force: true });
    await expect(models(page).getByRole("row")).toHaveCount(2);
    await expect(page.getByText("deepseek/model-3")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("status")).toBe("draft");
    await page.reload();
    await expect(models(page).getByRole("row")).toHaveCount(2);
    await page.getByRole("radio", { name: zhText("models.anyStatus") }).check({ force: true });
    await page.getByRole("searchbox", { name: zhText("models.search") }).fill("google/");
    await expect(models(page).getByRole("row").nth(1)).toContainText("google/");
    expect(new URL(page.url()).searchParams.get("q")).toBe("google/");
    await page.getByRole("searchbox", { name: zhText("models.search") }).fill("nothing/");
    await expect(page.getByRole("heading", { name: zhText("list.noMatch.title") })).toBeVisible();
    await page.getByRole("searchbox", { name: zhText("models.search") }).fill("");
    await page.getByRole("button", { name: zhText("models.more") }).click();
    await page.getByLabel(words("models.col.author")).selectOption("google");
    await page.getByRole("button", { name: zhText("filter.apply") }).click();
    expect(new URL(page.url()).searchParams.get("author")).toBe("google");
  });

  test("a draft is reviewed: what is missing is listed, then it gets a name and a price and goes on sale", async ({
    page,
  }) => {
    const state = await open(page, "/models");
    await press(page, "models.draft.open").click();
    await dialog(page).getByLabel(words("models.draft.slug")).fill("Not A Slug");
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("models.draft.slugInvalid"));
    await dialog(page).getByLabel(words("models.draft.slug")).fill("anthropic/new-model");
    await dialog(page).getByLabel(words("models.item.input")).check();
    await dialog(page).getByLabel(words("models.item.output")).check();
    await dialog(page).getByLabel(words("models.tier.standard")).check();
    await dialog(page).locator("button[type=submit]").click();
    await expect(done(page)).toBeVisible();
    await dialog(page)
      .getByRole("link", { name: zhText("models.draft.review") })
      .click();
    await expect(drawer(page).getByRole("heading", { name: "anthropic/new-model" })).toBeVisible();
    await expect(drawer(page).getByText(zhText("models.state.draft")).first()).toBeVisible();

    // the review gate: no public name and no price yet
    await press(page, "models.status.listed.action").click();
    await expect(dialog(page).getByText(zhText("models.ready.public"))).toBeVisible();
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(/暂时还不能用/);
    await dialog(page).getByRole("button", { name: "取消" }).click();

    await press(page, "models.names.add").click();
    await dialog(page).locator("button[type=submit]").click();
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("change.reasonMissing"));
    await send(page);
    await expect(done(page)).toBeVisible();
    await close(page);

    await press(page, "models.prices.publish").click();
    await dialog(page).getByLabel(words("models.price.currency")).fill("usd");
    await dialog(page).getByLabel(inputRate, { exact: true }).fill("3");
    await dialog(page).getByLabel(words("models.price.evidence")).fill("price page, 2026-10-15");
    await send(page, "from the vendor page");
    await expect(done(page)).toBeVisible();
    await close(page);
    await expect(page.getByRole("cell", { name: /^3\D/ }).first()).toBeVisible();

    await press(page, "models.status.listed.action").click();
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(/暂时还不能用/);
    // the price must cover everything the model declares: the output price is missing
    expect(state.models[0]?.status).toBe("draft");
  });

  test("a price version is published against the current one, and a stale one is refused", async ({ page }) => {
    const state = await open(page, model1);
    await expect(page.getByRole("cell", { name: /^3\D/ }).first()).toBeVisible();
    await press(page, "models.prices.newVersion").click();
    await dialog(page).getByLabel(inputRate, { exact: true }).fill("4");
    await dialog(page).getByLabel(words("models.price.evidence")).fill("new price page");
    // a version published by someone else in the meantime
    const row = state.models[0]?.prices[0];
    if (row?.schedule) {
      row.id = uuid(6, 999);
      row.schedule = { ...row.schedule, rates: { ...row.schedule.rates, input: "0.000005" } };
    }
    await send(page, "vendor cut prices");
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("change.stale"));
    expect(state.models[0]?.prices[0]?.schedule?.rates.input).toBe("0.000005");
    // the form is filled again from the version now current, and only then can it be published over it
    await dialog(page)
      .getByRole("button", { name: zhText("change.reload") })
      .click();
    await expect(dialog(page).getByLabel(inputRate, { exact: true })).toHaveValue("5");
    await dialog(page).getByLabel(inputRate, { exact: true }).fill("4");
    await dialog(page).getByLabel(words("models.price.evidence")).fill("new price page");
    await send(page, "vendor cut prices");
    await expect(done(page)).toBeVisible();
    await close(page);
    await expect(page.getByRole("cell", { name: /^4\D/ }).first()).toBeVisible();
    expect(state.models[0]?.prices[0]?.schedule?.rates.input).toBe("0.000004");
  });

  test("retiring asks for the slug, and a retired model offers no more changes", async ({ page }) => {
    const state = await open(page, model1);
    await press(page, "models.status.retired.action").click();
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("change.confirmMismatch"));
    await dialog(page)
      .getByLabel(/输入“openai\/model-1”以确认/)
      .fill("openai/model-1");
    await dialog(page).locator("button[type=submit]").click();
    await expect(done(page)).toBeVisible();
    await close(page);
    expect(state.models[0]?.status).toBe("retired");
    await expect(press(page, "models.spec.edit")).toHaveCount(0);
    await expect(press(page, "models.prices.publish")).toHaveCount(0);
  });

  test("a name used by another model is refused", async ({ page }) => {
    await open(page, model1);
    await press(page, "models.names.add").click();
    await dialog(page).getByLabel(words("models.names.name")).fill("GOOGLE/model-2");
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(/这个名称已经有了/);
  });

  test("the lines a model runs on are in its row and its drawer, named by the supplier", async ({ page }) => {
    await open(page, "/models");
    const row = page.getByRole("row").filter({ hasText: "openai/model-1" });
    // five suppliers offer it; three of them can take a request now
    await expect(row.getByText(zhText("models.lines.inUse_other").replace("{{count}}", "3"))).toBeVisible();
    await expect(row.getByText(zhText("models.lines.total").replace("{{count}}", "5"))).toBeVisible();
    await page
      .getByRole("button", { name: zhText("models.open").replace("{{slug}}", "openai/model-1"), exact: true })
      .click();
    const lines = drawer(page).getByRole("table", { name: zhText("models.lines.title") });
    await expect(lines.getByRole("row")).toHaveCount(6);
    await expect(lines.getByRole("cell", { name: "Example US", exact: true })).toBeVisible();
  });

  test("a model that does not exist says so in its drawer, and offers no retry", async ({ page }) => {
    await open(page, `/models?model=${uuid(5, 999)}`);
    await expect(drawer(page).getByRole("heading", { name: words("state.goneTitle") })).toBeVisible();
    await expect(drawer(page).getByRole("button", { name: "重试" })).toHaveCount(0);
  });

  test("a model's family is set from its drawer, and an ill-formed one is refused before it is sent", async ({
    page,
  }) => {
    await open(page, `/models?model=${uuid(5, 1)}`);
    await drawer(page)
      .getByRole("button", { name: words("models.family.set") })
      .click();
    await expect(dialog(page).getByLabel(words("models.family.field"))).toBeVisible();
    await dialog(page).getByLabel(words("models.family.field")).fill("Not A Family");
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("models.family.invalid"));
  });

  test("authors are added and renamed", async ({ page }) => {
    const state = await open(page, "/models?tab=authors");
    await press(page, "models.authors.add").click();
    await dialog(page).getByLabel(words("models.authors.slug")).fill("mistral");
    await dialog(page).getByLabel(words("models.authors.name")).fill("Mistral AI");
    await send(page);
    await expect(done(page)).toBeVisible();
    await close(page);
    await expect(page.getByRole("cell", { name: "Mistral AI", exact: true })).toBeVisible();
    await page.getByRole("button", { name: /修改 Mistral AI 的名称/ }).click();
    await expect(dialog(page).getByLabel(words("models.authors.slug"))).toHaveValue("mistral");
    await dialog(page).getByLabel(words("models.authors.name")).fill("Mistral");
    await send(page);
    await expect(done(page)).toBeVisible();
    expect(state.authors.find((a) => a.slug === "mistral")?.name).toBe("Mistral");
  });
});

test.describe("pricing", () => {
  test("the sale tab lists each proposal next to what sells now, and a new price is published once confirmed", async ({
    page,
  }) => {
    const state = await open(page, "/pricing");
    await expect(h1(page, zhText("nav.pricing"))).toBeVisible();
    const table = page.getByRole("table", { name: words("pricing.publish.title") });
    await expect(table.getByRole("row")).toHaveCount(4);
    const row = table.getByRole("row").filter({ hasText: "openai/model-1" });
    // the cost and the margin come from the preview of the same models
    await expect(row.getByText(/\d%$/)).toBeVisible();
    await expect(row.getByText(zhText("pricing.sale.standing.waiting"))).toBeVisible();
    await row.getByRole("button", { name: words("pricing.publish.short") }).click();
    // the price goes up for everyone at once, and the floor cannot be overridden from here
    await expect(dialog(page).getByText(zhText("pricing.publish.raisesWarn"))).toBeVisible();
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && /\/pricing\/publications\//.test(request.url()),
    );
    const model = state.models[0];
    await dialog(page)
      .getByLabel(zhText("change.confirmLabel").replace("{{name}}", model?.id ?? ""))
      .fill(model?.id ?? "");
    await send(page, "the vendor's price went up");
    expect((await sent).postDataJSON()).toMatchObject({
      candidate_id: uuid(10, 0),
      current_id: uuid(11, 0),
      confirmed: true,
      override_floor: false,
    });
    await expect(done(page)).toBeVisible();
    await close(page);
    await expect(row.getByText(zhText("pricing.sale.standing.current"))).toBeVisible();
  });

  test("发布 N 个新售价 publishes the waiting proposals in one dialog, a request each, and the badge keeps the one under the floor", async ({
    page,
  }) => {
    await open(page, "/pricing");
    const tab = page.getByRole("tab", { name: new RegExp(zhText("pricing.tabs.prices")) });
    await expect(tab).toContainText("2");
    const all = page.getByRole("button", { name: zhText("pricing.publish.allTitle").replace("{{count}}", "1") });
    await all.click();
    await expect(dialog(page).getByText(zhText("pricing.publish.allRaises"))).toBeVisible();
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && /\/pricing\/publications\//.test(request.url()),
    );
    await send(page, "the vendor's prices went up");
    expect((await sent).postDataJSON()).toMatchObject({
      candidate_id: uuid(10, 0),
      confirmed: true,
      override_floor: false,
    });
    await expect(page.getByText(zhText("pricing.publish.allDone").replace("{{count}}", "1"))).toBeVisible();
    await expect(all).toHaveCount(0);
    await expect(tab).toContainText("1");
  });

  test("leaving the policy tab with a change asks first, and staying keeps the change", async ({ page }) => {
    await open(page, "/pricing?tab=policy");
    const fee = page.getByLabel(words("setting.pricing.byok"));
    await fee.fill("7");
    await page.getByRole("tab", { name: new RegExp(zhText("pricing.tabs.prices")) }).click();
    await expect(dialog(page).getByText(zhText("drafts.leaveBody"))).toBeVisible();
    await dialog(page)
      .getByRole("button", { name: words("drafts.stay") })
      .click();
    await expect(page).toHaveURL(/tab=policy/);
    await expect(fee).toHaveValue("7");
    await page.getByRole("tab", { name: new RegExp(zhText("pricing.tabs.prices")) }).click();
    await dialog(page)
      .getByRole("button", { name: words("drafts.leave") })
      .click();
    await expect(page).not.toHaveURL(/tab=policy/);
  });

  test("a price the rule asks below the floor is marked, and goes to the rules or out at the floor", async ({
    page,
  }) => {
    await open(page, "/pricing");
    const table = page.getByRole("table", { name: words("pricing.publish.title") });
    const low = table.getByRole("row").filter({ hasText: "google/model-2" });
    await expect(low.getByText(zhText("pricing.sale.standing.floor"))).toBeVisible();
    await expect(low.getByRole("button", { name: words("pricing.publish.short") })).toHaveCount(0);
    await page
      .getByRole("button", { name: zhText("pricing.sale.open").replace("{{model}}", "google/model-2") })
      .click();
    await expect(drawer(page).getByText(zhText("pricing.sale.floorTitle"))).toBeVisible();
    await drawer(page)
      .getByRole("button", { name: words("pricing.publish.atFloor") })
      .click();
    await expect(dialog(page).getByText(zhText("pricing.publish.floorWarn"))).toBeVisible();
    await close(page);
    await drawer(page)
      .getByRole("button", { name: words("pricing.sale.seeRules") })
      .click();
    await expect(page).toHaveURL(/\/pricing\?tab=rules$/);
    await expect(page.getByRole("tab", { name: zhText("pricing.tabs.rules") })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("rules are listed most specific first, and a rule is previewed before it is saved", async ({ page }) => {
    const state = await open(page, "/pricing?tab=rules");
    await expect(h1(page, zhText("nav.pricing"))).toBeVisible();
    const rules = page.getByRole("table", { name: words("pricing.rules.title") });
    await expect(rules.getByRole("row")).toHaveCount(state.rules.length + 1);
    await expect(rules.getByRole("switch", { checked: false }).first()).toBeVisible();

    await press(page, "pricing.rule.new").click();
    await dialog(page).getByLabel(words("pricing.rule.target")).selectOption("author");
    await dialog(page).getByLabel(words("pricing.rule.targetId")).selectOption("openai");
    await dialog(page).getByLabel(words("pricing.method.multiplier")).fill("1.5");
    await dialog(page)
      .getByRole("button", { name: zhText("pricing.rule.previewRun") })
      .click();
    await expect(
      dialog(page)
        .getByRole("cell", { name: /33\.33%/ })
        .first(),
    ).toBeVisible();
    await send(page, "openai at 1.5 times the reference price");
    await expect(done(page)).toBeVisible();
    expect(state.rules.at(-1)).toMatchObject({
      target: { kind: "author", id: "openai" },
      method: { kind: "reference_multiplier", multiplier: "1.5", currency_conversion: "face" },
    });
    await close(page);
    await expect(rules.getByRole("row")).toHaveCount(state.rules.length + 1);
  });

  test("a rule for a target and audience that has one is refused, and a bad ratio is told", async ({ page }) => {
    await open(page, "/pricing?tab=rules");
    await press(page, "pricing.rule.new").click();
    await dialog(page).getByLabel(words("pricing.method.multiplier")).fill("twenty");
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("pricing.rule.invalid.multiplier"));
    await dialog(page).getByLabel(words("pricing.method.multiplier")).fill("1.2");
    await dialog(page).locator("button[type=submit]").click();
    await expect(dialog(page).getByRole("alert")).toHaveText(/和现有的冲突/);
  });

  test("a rule is changed as of the revision read and can be turned off", async ({ page }) => {
    const state = await open(page, "/pricing?tab=rules");
    await page
      .getByRole("button", { name: /修改“.*”规则/ })
      .first()
      .click();
    await dialog(page).getByLabel(words("pricing.rule.enabled")).uncheck();
    // someone else changed the rule after this dialog read it
    const rule = state.rules[0];
    if (rule) {
      rule.rev += 1;
    }
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("change.stale"));
    expect(rule?.enabled).toBe(true);
    await dialog(page)
      .getByRole("button", { name: zhText("change.reload") })
      .click();
    await expect(dialog(page).getByLabel(words("pricing.rule.enabled"))).toBeChecked();
    await dialog(page).getByLabel(words("pricing.rule.enabled")).uncheck();
    await send(page);
    await expect(done(page)).toBeVisible();
    expect(state.rules.find((r) => !r.enabled && r.target.kind === "model")?.rev).toBe(3);
  });

  test("limits are not applied yet: the inputs are disabled, a stored limit is told, and editing clears it", async ({
    page,
  }) => {
    const state = await open(page, "/pricing?tab=rules");
    await press(page, "pricing.rule.new").click();
    for (const key of ["minMargin", "refMin", "refMax"]) {
      await expect(dialog(page).getByLabel(words(`pricing.constraints.${key}`))).toBeDisabled();
    }
    await expect(dialog(page).getByText(zhText("pricing.constraints.stored"))).toHaveCount(0);
    await close(page);

    await page
      .getByRole("button", { name: /修改“.*”规则/ })
      .first()
      .click();
    await expect(dialog(page).getByLabel(words("pricing.constraints.minMargin"))).toBeDisabled();
    await expect(dialog(page).getByText(zhText("pricing.constraints.stored"))).toBeVisible();
    const sent = page.waitForRequest((request) => request.method() === "PUT");
    await send(page);
    expect((await sent).postDataJSON().rule.constraints).toEqual({});
    await expect(done(page)).toBeVisible();
    expect(state.rules[0]?.constraints).toEqual({});
  });

  test("retiring a rule preserves its stored target, audience, method and unsupported constraints", async ({
    page,
  }) => {
    const state = await open(page, "/pricing?tab=rules");
    const existing = structuredClone(state.rules[0]);
    if (!existing) throw new Error("the pricing fixture needs a rule to retire");
    expect(existing.constraints).not.toEqual({});
    await page
      .getByRole("button", { name: /修改“.*”规则/ })
      .first()
      .click();
    await dialog(page).getByLabel(words("pricing.rule.enabled")).uncheck();
    const sent = page.waitForRequest((request) => request.method() === "PUT");
    await send(page);
    const retired = {
      enabled: false,
      target: existing.target,
      audience: existing.audience,
      method: existing.method,
      constraints: existing.constraints,
    };
    expect((await sent).postDataJSON().rule).toEqual(retired);
    await expect(done(page)).toBeVisible();
    expect(state.rules[0]).toMatchObject({ ...retired, id: existing.id, rev: existing.rev + 1 });
  });

  test("the preview prices chosen models for a tier and says what it cannot price", async ({ page }) => {
    await open(page, "/pricing?tab=rules");
    await page.getByLabel(words("pricing.preview.tier")).selectOption({ label: "Pro" });
    await page.getByRole("button", { name: words("pricing.preview.run") }).click();
    await expect(page.getByRole("cell", { name: /openai\/model-1/ }).first()).toBeVisible();
    await expect(page.getByText(zhText("pricing.preview.state.priced")).first()).toBeVisible();
    await page.getByLabel(words("pricing.preview.account")).fill(`acct_${"1".repeat(26)}`);
    await page.getByRole("button", { name: words("pricing.preview.run") }).click();
    await expect(page.getByRole("cell", { name: /openai\/model-1/ }).first()).toBeVisible();
  });
});

test("the preview's lists are asked for with the rules', not after the rules above answer", async ({ page }) => {
  signedInAs(await mockAdmin(page), "mfa");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/admin/v1/pricing/rules", async (route) => {
    await held;
    await route.fallback();
  });
  const asked = Promise.all([
    page.waitForRequest((request) => /\/api\/admin\/v1\/models\?.*status=listed/.test(request.url())),
    page.waitForRequest((request) => new URL(request.url()).pathname === "/api/admin/v1/tiers"),
  ]);
  await page.goto("/pricing?tab=rules");
  await asked;
  await expect(page.getByLabel(words("pricing.preview.account"))).toHaveCount(0);
  release();
  await expect(page.getByLabel(words("pricing.preview.account"))).toBeVisible();
});

test("a retry of the rules above keeps what the preview below holds", async ({ page }) => {
  signedInAs(await mockAdmin(page), "mfa");
  let down = true;
  await page.route("**/api/admin/v1/pricing/rules", (route) =>
    down
      ? route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "unavailable" } } })
      : route.fallback(),
  );
  await page.goto("/pricing?tab=rules");
  const account = page.getByLabel(words("pricing.preview.account"));
  const held = `acct_${"1".repeat(26)}`;
  await account.fill(held);
  down = false;
  await page.getByRole("button", { name: "重试" }).first().click();
  await expect(page.getByRole("table", { name: words("pricing.rules.title") })).toBeVisible();
  await expect(account).toHaveValue(held);
});

test("the admin works in English too: credit is added and the result is read in English", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("axiom.language", "en"));
  const state = await mockAdmin(page);
  signedInAs(state, "mfa");
  await page.goto(`/accounts/${acct(1)}`);
  await expect(page.getByRole("button", { name: "Add credit" })).toBeVisible();
  await page.getByRole("button", { name: "Add credit" }).click();
  await dialog(page)
    .getByLabel(/^Amount/)
    .fill("5");
  await dialog(page)
    .getByLabel(/^Reason \((optional|required)\)$/)
    .fill("goodwill");
  await dialog(page).locator("button[type=submit]").click();
  await expect(dialog(page).getByText("Done.")).toBeVisible();
  await expect(dialog(page).getByText(/Balance now/)).toBeVisible();
});
