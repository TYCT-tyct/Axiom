import { expect, type Page, test } from "@playwright/test";
import { uuid } from "./admin-data.ts";
import { siteId } from "./admin-fixtures.ts";
import { close, dialog, done, open, reviewButton, send } from "./admin-page.ts";
import { apps } from "./apps.ts";
import { words, zhText } from "./words.ts";

// What the routing page sends (api/admin.yaml, tag Routing): the shared rules editor writes back what it does not show,
// a platform preset is priced in the currency it names, and a platform preset's line order is edited in its drawer.

test.use({ baseURL: apps[2].url, timezoneId: "Asia/Shanghai" });

// Every write of a preset the page sends: its method, its path and its body.
function writes(page: Page) {
  const sent: { method: string; path: string; body: Record<string, unknown> }[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() !== "GET" && url.includes("/routing-presets") && !url.includes("/routing-presets/checks")) {
      sent.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() });
    }
  });
  return sent;
}

// The preset's drawer, opened from its row: the row's own button is its first cell, which starts with the name.
const openPreset = (page: Page, name: string) =>
  page
    .getByRole("row")
    .filter({ hasText: name })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .first()
    .click();
const press = (page: Page, key: string) => page.getByRole("button", { name: words(key) });

test("an edit of a platform preset keeps the run-time settings the editor does not show", async ({ page }) => {
  // The page's old address lands on the page.
  await open(page, "/routing-presets");
  await expect(page).toHaveURL(/\/routing\?tab=presets$/);
  const sent = writes(page);
  await openPreset(page, "Official only");
  await press(page, "routingPresets.order.rules").click();
  await dialog(page).getByLabel(words("routingPresets.form.name")).fill("Official sources only");
  await send(page);
  await expect(done(page)).toBeVisible();
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/api/admin/v1/routing-presets/${uuid(16, 1)}`,
      body: {
        name: "Official sources only",
        rules: { default: { classes: ["official"] }, advanced: { order: ["Maple"] } },
        revision: 1,
        reason: "because the owner asked",
      },
    },
  ]);
});

test("a platform preset's line order is changed in its drawer, and only a change can be saved", async ({ page }) => {
  await open(page, `/routing?preset=${uuid(16, 1)}`);
  const sent = writes(page);
  const save = press(page, "routingPresets.order.save");
  await expect(save).toBeDisabled();
  // The order has one line; a second one is added behind it, and the first can no longer be the only one taken out.
  await expect(
    page.getByRole("button", { name: zhText("routingPresets.order.remove").replace("{{name}}", "Supplier 1") }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: zhText("routingPresets.order.addNamed").replace("{{name}}", "Example US") })
    .click();
  await expect(save).toBeEnabled();
  await page.getByRole("button", { name: zhText("routingPresets.order.up").replace("{{name}}", "Example US") }).click();
  // Checking the lines before saving: the lines in the order can take requests.
  await press(page, "routingPresets.order.check").click();
  await expect(page.getByText(words("routingPresets.order.allUp"))).toBeVisible();
  await save.click();
  await send(page);
  await expect(page.getByText(words("routingPresets.order.toast"))).toBeVisible();
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/api/admin/v1/routing-presets/${uuid(16, 1)}`,
      body: {
        name: "Official only",
        rules: { default: { classes: ["official"] }, advanced: { order: ["Maple 2", "Maple"] } },
        revision: 1,
        reason: "because the owner asked",
      },
    },
  ]);
});

test("new presets default to platform and submit to the chosen scope with its price currency", async ({ page }) => {
  await open(page, "/routing?tab=presets");
  const sent = writes(page);
  for (const [slug, price, scope] of [
    ["cheap-eur", "2.5", "platform"],
    ["any", "", "platform"],
    ["site-preset", "", "site"],
  ] as const) {
    if (scope === "site") await page.getByRole("radio", { name: words("routingPresets.scope.site") }).click();
    await press(page, "routingPresets.newPreset").click();
    await expect(dialog(page).getByRole("radio", { name: words("routingPresets.scope.platform") })).toBeChecked();
    if (scope === "site")
      await dialog(page)
        .getByRole("radio", { name: words("routingPresets.scope.site") })
        .click();
    await dialog(page).getByLabel(words("routingPresets.form.slug")).fill(slug);
    await dialog(page).getByLabel(words("routingPresets.form.name")).fill(slug);
    if (scope === "platform") await dialog(page).getByLabel(words("routingPresets.form.currency")).fill("eur");
    await dialog(page).getByLabel(words("presetRules.prices.prompt")).first().fill(price);
    await send(page);
    await expect(done(page)).toBeVisible();
    await close(page);
  }
  expect(sent.map(({ path, body }) => [path, body.slug, body.currency, body.rules])).toEqual([
    ["/api/admin/v1/routing-presets", "cheap-eur", "EUR", { default: { max_price: { prompt: "2.5" } } }],
    ["/api/admin/v1/routing-presets", "any", undefined, { default: {} }],
    [`/api/admin/v1/sites/${siteId}/routing-presets`, "site-preset", undefined, { default: {} }],
  ]);
});

test("one vendor rule reads in the singular, and the key count has its own column", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("axiom.language", "en"));
  await open(page, "/routing?tab=presets");
  await page.setViewportSize({ width: 1280, height: 900 });
  // The site preset has one rule by vendor or model, and the summary under the name counts it as one.
  await expect(page.getByText(words("presetRules.summary.overrides_one")).first()).toBeVisible();
  // On a desktop the key count sits in its own column in the page's number format (a phone or a tablet keeps the preset
  // and its order).
  const counted = page.getByRole("row").filter({ hasText: "Cheapest, in dollars" });
  await expect(counted.getByRole("cell", { name: "12,345 keys", exact: true })).toBeVisible();
  // The system preset has no count: it says what it is.
  const system = page.getByRole("row").filter({ hasText: "Allow all" });
  await expect(system.getByText(words("routingPresets.keys.system")).first()).toBeVisible();
});

test("the key count keeps the same number format in Chinese", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("axiom.language", "zh"));
  await open(page, "/routing?tab=presets");
  await page.setViewportSize({ width: 1280, height: 900 });
  const counted = page.getByRole("row").filter({ hasText: "Cheapest, in dollars" });
  await expect(counted.getByRole("cell", { name: "12,345 个 key", exact: true })).toBeVisible();
});

test("the source classes and the defaults are tabs of the page, and the old address of the classes lands on theirs", async ({
  page,
}) => {
  await open(page, "/source-classes");
  await expect(page).toHaveURL(/\/routing\?tab=sources$/);
  await expect(page.getByRole("tab", { name: zhText("routingPresets.tabs.sources") })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("tab", { name: zhText("routingPresets.tabs.defaults") }).click();
  await expect(page).toHaveURL(/\/routing\?tab=defaults$/);
  await expect(page.getByRole("heading", { name: words("routingPresets.limits.title") })).toBeVisible();
});

// The limits are rows of the page: a submit sends the numbers the server holds beside the one changed, so a field nobody
// set stays left to the default in code.
test("a limit row is submitted with the record's held values and nothing else", async ({ page }) => {
  const read = page.waitForResponse((r) => r.request().method() === "GET" && r.url().endsWith("/routing-limits"));
  await open(page, "/routing?tab=defaults");
  const held = (await (await read).json()) as { limits: Record<string, unknown> };
  await page.getByLabel(words("setting.routing.kept")).fill("60");
  await reviewButton(page).click();
  const write = page.waitForRequest(
    (request) => request.method() === "PUT" && request.url().endsWith("/routing-limits"),
  );
  await send(page, "keep more versions");
  const { limits } = (await write).postDataJSON() as { limits: Record<string, unknown> };
  expect(limits).toEqual({ ...held.limits, kept_versions: 60 });
});
