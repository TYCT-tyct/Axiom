import { expect, test } from "@playwright/test";
import { mockAdmin } from "./admin-api.ts";
import { uuid } from "./admin-data.ts";
import { approvalsOf } from "./admin-operations.ts";
import { close, dialog, open, send } from "./admin-page.ts";
import { apps } from "./apps.ts";
import { signedInAs } from "./mock-auth.ts";
import { words, zhText } from "./words.ts";

// The operations approvals against the mocked API (admin-operations.ts): the list and its state filter, what an
// approval's page shows of the caps it was weighed against, and what a decision says it did, read from the answer.

test.use({ baseURL: apps[2].url, timezoneId: "Asia/Shanghai" });

const credit = `/approvals/${uuid(17, 1)}`;
const approvePath = `**/api/admin/v1/operations/approvals/${uuid(17, 1)}/approve`;

test.describe("operations approvals", () => {
  test("lists what waits as a queue with the open proposal beside it, and the decided ones as a table", async ({
    page,
  }) => {
    const state = await open(page, "/approvals");
    const queue = page.getByRole("list", { name: zhText("approvals.board.queue.label") });
    await expect(queue.getByRole("listitem")).toHaveCount(4);
    // The first proposal is open beside the queue, with everything a decision needs: who and what, why (the agent's words
    // and the server's grounds), what it changes, and how far the day's limit is.
    const gift = page.getByRole("region", { name: /Northwind/ });
    await expect(gift).toContainText(zhText("approvals.risk.gift"));
    await expect(gift.getByText(words("approvals.expiresIn_other"))).toBeVisible();
    await expect(gift.getByText(approvalsOf(state)[0]?.agent_reason ?? "")).toBeVisible();
    await expect(gift.getByText(zhText("approvals.why.always.gift"))).toBeVisible();
    await expect(gift.getByText(zhText("approvals.board.diff.amount"))).toBeVisible();
    await expect(gift).toContainText("25.00");
    await expect(gift.getByText(/今日已批/)).toBeVisible();
    // A top-up says the caps it went over, and a sale price what it was and what it will be, once opened from the queue.
    await queue.getByRole("button", { name: /Relay One/ }).click();
    const topUp = page.getByRole("region", { name: /Relay One/ });
    await expect(topUp.getByText(words("approvals.why.single"))).toContainText("10.00");
    await queue.getByRole("button", { name: /Claude Opus 5.5/ }).click();
    const price = page.getByRole("region", { name: /Claude Opus 5.5/ });
    await expect(price.getByText(zhText("models.item.input"))).toBeVisible();
    await expect(price).toContainText("4.5 USD");

    await page.getByText(zhText("approvals.board.done"), { exact: true }).click();
    expect(new URL(page.url()).searchParams.get("view")).toBe("done");
    const table = page.getByRole("table", { name: zhText("approvals.board.done") });
    await expect(table.getByRole("row")).toHaveCount(5);
    await table.getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toMatch(/^\/approvals\/[0-9a-f-]+$/);
  });

  test("an address that names a state lands on the decided ones narrowed to it", async ({ page }) => {
    await open(page, "/approvals?state=expired");
    const table = page.getByRole("table", { name: zhText("approvals.board.done") });
    await expect(table.getByRole("row")).toHaveCount(2);
  });

  test("deciding the open proposal says what was done and takes it out of the queue", async ({ page }) => {
    const state = await open(page, "/approvals");
    const queue = page.getByRole("list", { name: zhText("approvals.board.queue.label") });
    const gift = page.getByRole("region", { name: /Northwind/ });
    await gift.getByRole("button", { name: zhText("approvals.approve") }).click();
    await dialog(page).getByLabel(words("change.reasonRequired")).fill("checked the incident and the account");
    await dialog(page).locator("button[type=submit]").click();
    await expect(page.getByText(zhText("approvals.done.gift"))).toBeVisible();
    await expect(gift).toHaveCount(0);
    expect(approvalsOf(state)[0]?.state).toBe("approved");
    expect(approvalsOf(state)[0]?.decision_reason).toBe("checked the incident and the account");
    await expect(queue.getByRole("listitem")).toHaveCount(3);

    // The next one is open now; rejecting it leaves the queue again.
    const topUp = page.getByRole("region", { name: /Relay One/ });
    await topUp.getByRole("button", { name: zhText("approvals.reject") }).click();
    await send(page, "the balance is fine");
    await expect(topUp).toHaveCount(0);
    expect(approvalsOf(state)[1]?.state).toBe("rejected");
  });

  test("a proposal whose time ran out is not in the queue to be decided", async ({ page }) => {
    const state = await mockAdmin(page, "usual");
    signedInAs(state, "mfa");
    const first = approvalsOf(state)[0];
    if (first) first.expires_at = new Date(Date.now() - 60_000).toISOString();
    await page.goto("/approvals");
    const queue = page.getByRole("list", { name: zhText("approvals.board.queue.label") });
    await expect(queue.getByRole("listitem")).toHaveCount(3);
    await expect(page.getByRole("region", { name: /Northwind/ })).toHaveCount(0);
  });

  // Two low-risk grants are of one kind: they are ticked together and approved one by one, a request each.
  test("ticks two low-risk grants and approves them together, one request each", async ({ page }) => {
    const state = await mockAdmin(page, "usual");
    signedInAs(state, "mfa");
    const [first] = approvalsOf(state);
    if (!first) throw new Error("the usual approvals have no grant");
    approvalsOf(state).unshift({
      ...first,
      id: uuid(17, 9),
      operation_id: uuid(18, 9),
      summary: { ...(first.summary as object), account: "Fabrikam" },
    });
    const approved: string[] = [];
    await page.route("**/api/admin/v1/operations/approvals/*/approve", (route) => {
      approved.push(route.request().url().split("/").at(-2) ?? "");
      return route.fallback();
    });
    await page.goto("/approvals");
    const queue = page.getByRole("list", { name: zhText("approvals.board.queue.label") });
    await expect(queue.getByRole("checkbox")).toHaveCount(2);
    for (const box of await queue.getByRole("checkbox").all()) await box.click();
    await page.getByRole("button", { name: zhText("approvals.board.bulk.action") }).click();
    await expect(dialog(page)).toContainText("Fabrikam");
    await expect(dialog(page)).toContainText("Northwind");
    await send(page, "both are the same goodwill credit");
    await expect(dialog(page)).toContainText(zhText("approvals.done.gift"));
    expect(approved.toSorted()).toEqual([uuid(17, 1), uuid(17, 9)].toSorted());
    // Nothing else waiting was touched.
    expect(
      approvalsOf(state)
        .filter((one) => one.state === "pending")
        .map((one) => one.id),
    ).toEqual([uuid(17, 2), uuid(17, 3), uuid(17, 4)]);
  });

  test("on a narrow window a proposal opens in a drawer with the same buttons", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await open(page, "/approvals");
    await expect(page.getByRole("region", { name: /Northwind/ })).toHaveCount(0);
    await page.getByRole("button", { name: /Northwind/ }).click();
    const drawer = page.getByRole("dialog", { name: /Northwind/ });
    await expect(drawer.getByRole("button", { name: zhText("approvals.approve") })).toBeVisible();
    await expect(drawer.getByRole("button", { name: zhText("approvals.reject") })).toBeVisible();
  });

  test("an approved credit grant says it was given, and the page offers no second decision", async ({ page }) => {
    const state = await open(page, credit);
    const caps = page.getByRole("table", { name: zhText("approvals.cap.title") });
    await expect(page.locator("p", { hasText: zhText("approvals.cap.amount") })).toContainText("25.00");
    await expect(caps.getByRole("row").filter({ hasText: zhText("approvals.cap.daily") })).toContainText("500.00");
    await expect(page.getByText(approvalsOf(state)[0]?.agent_reason ?? "")).toBeVisible();
    // Why it waited, as the server says: a credit grant always asks, and its autonomous caps bind nothing, so no row
    // is marked over though $25 is more than the $10 for one operation.
    await expect(page.getByText(zhText("approvals.why.always.gift"))).toBeVisible();
    await expect(caps.getByText(zhText("approvals.cap.over"))).toHaveCount(0);
    await expect(page.getByText("ops@northwind.example").first()).toBeVisible();
    // The raw data is there, closed.
    const raw = page.getByText(zhText("approvals.raw.title"));
    await expect(page.getByText(/"policy_rev": 3/)).toBeHidden();
    await raw.click();
    await expect(page.getByText(/"policy_rev": 3/)).toBeVisible();
    await page.getByRole("button", { name: zhText("approvals.approve") }).click();
    await expect(dialog(page)).toContainText("25.00");
    await send(page, "checked the incident and the account");
    await expect(dialog(page).getByText(zhText("approvals.done.gift"))).toBeVisible();
    expect(approvalsOf(state)[0]?.state).toBe("approved");
    expect(approvalsOf(state)[0]?.decision_reason).toBe("checked the incident and the account");
    await close(page);
    await expect(page.getByRole("button", { name: zhText("approvals.approve") })).toHaveCount(0);
    await expect(page.getByText(zhText("approvals.state.approved"), { exact: true })).toBeVisible();
  });

  // An answer whose operation did not run is no success: neither the generic "Done" nor a good tone.
  for (const [name, answer, outcome, text] of [
    [
      "whose target changed",
      { state: "approved", operation_state: "rejected", error_code: "unprocessable" },
      "refused",
      "approvals.refused",
    ],
    ["whose proposer is gone", { state: "canceled", operation_state: "canceled" }, "canceled", "approvals.canceled"],
  ] as const) {
    test(`an approval ${name} says the operation did not run`, async ({ page }) => {
      const state = await open(page, credit);
      await page.route(approvePath, (route) => route.fulfill({ json: { ...approvalsOf(state)[0], ...answer } }), {
        times: 1,
      });
      await page.getByRole("button", { name: zhText("approvals.approve") }).click();
      await send(page);
      await expect(dialog(page).getByText(words(text))).toBeVisible();
      await expect(dialog(page).getByText(zhText(`approvals.outcome.${outcome}`), { exact: true })).toBeVisible();
      await expect(dialog(page).getByText(zhText("change.done"), { exact: true })).toHaveCount(0);
    });
  }

  test("approving a retirement asks for the model's name, as retiring it on its page does", async ({ page }) => {
    const state = await open(page, `/approvals/${uuid(17, 4)}`);
    await page.getByRole("button", { name: zhText("approvals.approve") }).click();
    await send(page);
    await expect(dialog(page).getByRole("alert")).toHaveText(zhText("change.confirmMismatch"));
    expect(approvalsOf(state)[3]?.state).toBe("pending");
    await dialog(page)
      .getByLabel(/输入“vendor\/old-model”以确认/)
      .fill("vendor/old-model");
    await dialog(page).locator("button[type=submit]").click();
    await expect(dialog(page).getByText(zhText("approvals.done.delisting"))).toBeVisible();
    expect(approvalsOf(state)[3]?.state).toBe("approved");
  });

  // An endpoint can rise under an unchanged model envelope (TestBasePrices): equal base prices are no proof then.
  test("equal base prices of a partial comparison do not read as no change", async ({ page }) => {
    const state = await mockAdmin(page, "usual");
    signedInAs(state, "mfa");
    const price = approvalsOf(state)[2];
    if (!price) throw new Error("the usual approvals have no price");
    const summary = price.summary as Record<string, unknown>;
    price.summary = { ...summary, proposed: summary.current, prices_complete: false };
    await page.goto(`/approvals/${uuid(17, 3)}`);
    await expect(page.getByText(zhText("approvals.prices.partialNone"))).toBeVisible();
    await expect(page.getByText(zhText("approvals.prices.partial"))).toBeVisible();
    await expect(page.getByText(zhText("approvals.prices.none"), { exact: true })).toHaveCount(0);
    await expect(page.getByText(zhText("approvals.prices.unlisted"), { exact: true })).toHaveCount(0);
  });

  test("on a phone the price table keeps its three values and their currency, scrolling inside its box", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, `/approvals/${uuid(17, 3)}`);
    const table = page.getByRole("table", { name: words("approvals.prices.title") });
    const input = table.getByRole("row").filter({ hasText: zhText("models.item.input") });
    await expect(input).toContainText("4 USD");
    await expect(input).toContainText("4.5 USD");
    await expect(table.getByRole("columnheader", { name: zhText("approvals.prices.cost"), exact: true })).toHaveCount(
      1,
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test("a top-up says each autonomous cap the server found it over, and marks those rows", async ({ page }) => {
    await open(page, `/approvals/${uuid(17, 2)}`);
    await expect(page.getByText(words("approvals.why.single"))).toContainText("10.00");
    await expect(page.getByText(words("approvals.why.objectDaily"))).toContainText("20.00");
    const caps = page.getByRole("table", { name: zhText("approvals.cap.title") });
    for (const [row, marked] of [
      ["single", 1],
      ["daily", 1],
      ["weekly", 0],
      ["objectDaily", 1],
      ["count", 0],
    ] as const) {
      await expect(
        caps
          .getByRole("row")
          .filter({ hasText: zhText(`approvals.cap.${row}`) })
          .getByText(zhText("approvals.cap.over")),
      ).toHaveCount(marked);
    }
  });

  test("an approval an older node asked for without reasons says it cannot tell why", async ({ page }) => {
    const state = await mockAdmin(page, "usual");
    signedInAs(state, "mfa");
    const topUp = approvalsOf(state)[1];
    if (topUp) topUp.reasons = undefined;
    await page.goto(`/approvals/${uuid(17, 2)}`);
    await expect(page.getByText(zhText("approvals.why.unavailable"))).toBeVisible();
    await expect(page.getByText(zhText("approvals.cap.over"))).toHaveCount(0);
  });

  test("an approval decided elsewhere meanwhile is refused with why", async ({ page }) => {
    const state = await open(page, credit);
    await page.getByRole("button", { name: zhText("approvals.reject") }).click();
    const approval = approvalsOf(state)[0];
    if (approval) approval.state = "expired";
    await send(page);
    await expect(dialog(page).getByText(zhText("approvals.conflict"))).toBeVisible();
  });

  test("a sale price shows its prices and envelope, and warns of what the envelope could not check", async ({
    page,
  }) => {
    await open(page, `/approvals/${uuid(17, 3)}`);
    await expect(page.getByText("Claude Opus 5.5").first()).toBeVisible();
    const prices = page.getByRole("table", { name: words("approvals.prices.title") });
    // Input moves from 4 to 4.5 per million tokens; cache reads keep their price, so they are not listed.
    await expect(prices.getByRole("row").filter({ hasText: zhText("models.item.input") })).toContainText(/4\D.*4\.5/);
    await expect(prices.getByRole("row").filter({ hasText: zhText("models.item.cache_read") })).toHaveCount(0);
    await expect(page.getByText(words("approvals.why.envelope.unknownCost"))).toBeVisible();
    const table = page.getByRole("table", { name: zhText("approvals.envelope.title") });
    await expect(table.getByRole("row").filter({ hasText: zhText("approvals.envelope.change") })).toContainText(
      "12.5%",
    );
    const margin = table.getByRole("row").filter({ hasText: zhText("approvals.envelope.margin") });
    await expect(margin).toContainText(zhText("approvals.envelope.unknownCost"));
    await expect(margin).toContainText(zhText("approvals.envelope.flag.unknownCost"));
  });
});
