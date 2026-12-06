import type { Page } from "@playwright/test";
import { mockAdmin } from "./admin-api.ts";
import type { AdminState } from "./admin-data.ts";
import { signedInAs } from "./mock-auth.ts";
import { words, zhText } from "./words.ts";

// The steps every admin page spec shares: a signed-in session against the mock, a dialog, and the change form it holds.

export async function open(
  page: Page,
  path: string,
  data: "usual" | "empty" | "worst" = "usual",
  over: Partial<AdminState> = {},
) {
  const state = await mockAdmin(page, data, over);
  signedInAs(state, "mfa");
  await page.goto(path);
  return state;
}

// The rows of a group of settings sit folded under 逐项调整 (admin/src/setting-preset-card.tsx) until the fold is opened:
// opens every fold the page has. timeout bounds the wait for the first one, for a page that may have none.
export async function unfold(page: Page, timeout?: number) {
  const folds = page.getByRole("button", { name: zhText("presets.adjust"), expanded: false });
  await folds.first().waitFor({ timeout });
  while (await folds.count()) await folds.first().click();
}

// The button that opens the submit dialog: the settings pages have it in the side column and in the bar at the bottom,
// and the bar's, which comes last, is the one that is there at every width.
export const reviewButton = (page: Page) =>
  page.getByRole("button", { name: new RegExp(words("drafts.review").source.replace(/\$$/, "")) }).last();

// The change's dialog, which sits in the drawer it was opened from when there is one.
export const dialog = (page: Page) => page.locator("dialog.nkdlg");

// The reason every change asks for, and the button that sends it.
export async function send(page: Page, reason = "because the owner asked") {
  await dialog(page).getByLabel(words("change.reasonRequired")).fill(reason);
  await dialog(page).locator("button[type=submit]").click();
}

// The dialog has an icon button for closing and the result's own: the result's comes last.
export const close = (page: Page) =>
  dialog(page)
    .getByRole("button", { name: zhText("change.close") })
    .last()
    .click();

export const done = (page: Page) => dialog(page).getByText(zhText("change.done"));
