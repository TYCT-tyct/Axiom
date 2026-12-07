import { expect, type Page, test } from "@playwright/test";
import { mockAdmin } from "./admin-api.ts";
import { uuid } from "./admin-data.ts";
import { acct } from "./admin-scenes.ts";
import { apps } from "./apps.ts";
import { freeze } from "./design/stage.ts";
import { knownEmail, knownPassword, limitedEmail, mfaEmail, signedInAs } from "./mock-auth.ts";
import { words, zhText } from "./words.ts";

// Who may use the admin and what they see: the sign-in with two-step verification the admin requires, a person who has
// not set it up yet, the permissions that decide the pages, and the four states of a view of data.

test.use({ baseURL: apps[2].url, timezoneId: "Asia/Shanghai" });

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function signIn(page: Page, email: string, password = knownPassword) {
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "继续", exact: true }).click();
}

const h1 = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test.describe("signing in", () => {
  test("a password and then a code open the first page the session may use", async ({ page }) => {
    const errors = collectErrors(page);
    const state = await mockAdmin(page);
    await page.goto("/");
    await expect(h1(page, "登录管理后台")).toBeVisible();
    await expect(page).toHaveTitle("登录管理后台 · Axiom");

    await signIn(page, mfaEmail, "wrong");
    await expect(page.getByRole("alert")).toHaveText(/邮箱或密码不对/);
    await signIn(page, mfaEmail);
    await expect(h1(page, "两步验证")).toBeVisible();
    await page.getByLabel("6 位数字").fill("000000");
    await page.getByRole("button", { name: "验证" }).click();
    await expect(page.getByRole("alert")).toHaveText(/验证码不对/);
    // Without the phone, the same field takes a recovery code, and back.
    await page.getByRole("button", { name: "手机不在身边，用恢复码" }).click();
    await expect(page.getByLabel("恢复码")).toBeVisible();
    await page.getByRole("button", { name: "用验证器上的数字" }).click();
    await page.getByLabel("6 位数字").fill("123456");
    await page.getByRole("button", { name: "验证" }).click();

    await expect(h1(page, zhText("dashboard:title"))).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/");
    expect(state.log.filter((line) => line === "POST /auth/sign-in")).toHaveLength(2);
    // the browser logs the 401s (no session yet, a wrong password, a wrong code) itself
    expect(errors.filter((line) => !line.startsWith("Failed to load resource"))).toEqual([]);
  });

  test("a two-step sign-in that is spent is signed out, and stays so after a reload", async ({ page }) => {
    const state = await mockAdmin(page);
    await page.goto("/");
    await signIn(page, mfaEmail);
    await expect(h1(page, "两步验证")).toBeVisible();
    for (let i = 0; i < 5; i++) {
      await page.getByLabel("6 位数字").fill("000000");
      await page.getByRole("button", { name: "验证" }).click();
      await expect(page.getByRole("alert")).toHaveText(/验证码不对/);
    }
    // a right code once the attempts are spent: the server answers that the sign-in is over
    await page.getByLabel("6 位数字").fill("123456");
    await page.getByRole("button", { name: "验证" }).click();
    await expect(h1(page, "登录管理后台")).toBeVisible();
    await expect(page.getByText("上一次登录已经失效，请重新登录。")).toBeVisible();
    expect(state.level).toBe("none");
    await page.reload();
    await expect(h1(page, "登录管理后台")).toBeVisible();
  });

  test("a second step that passed but whose session could not be read offers only that read again", async ({
    page,
  }) => {
    const state = await mockAdmin(page);
    let unreadable = true;
    await page.route("**/api/admin/v1/session", (route) => {
      if (state.level !== "mfa" || !unreadable) return route.fallback();
      return route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "unavailable" } } });
    });
    await page.goto("/");
    await signIn(page, mfaEmail);
    await page.getByLabel("6 位数字").fill("123456");
    await page.getByRole("button", { name: "验证" }).click();
    await expect(page.getByText("验证已通过，但没能读取登录状态。")).toBeVisible();
    await expect(page.getByLabel("6 位数字")).toHaveCount(0);
    unreadable = false;
    await page.getByRole("button", { name: "重试" }).click();
    await expect(h1(page, zhText("dashboard:title"))).toBeVisible();
    expect(state.log.filter((line) => line === "POST /auth/mfa" || line === "POST /auth/sign-out")).toEqual([
      "POST /auth/mfa",
    ]);
  });

  test("a pending sign-in that expired while its step was open ends on the sign-in page, which says why", async ({
    page,
  }) => {
    const state = await mockAdmin(page);
    await page.goto("/");
    await signIn(page, mfaEmail);
    await page.getByLabel("6 位数字").fill("123456");
    // the pending session runs out on the server: the code and the session read are refused alike (401)
    state.level = "none";
    await page.getByRole("button", { name: "验证" }).click();
    await expect(h1(page, "登录管理后台")).toBeVisible();
    await expect(page.getByText("上一次登录已经失效，请重新登录。")).toBeVisible();
    expect(state.log.filter((line) => line === "POST /auth/sign-out")).toEqual([]);
  });

  test("a spent challenge whose sign-out fails says so, with no code to send, and the sign-out can be tried again", async ({
    page,
  }) => {
    await mockAdmin(page);
    // the first sign-out fails; the one tried again goes through
    let failing = true;
    await page.route("**/api/admin/v1/auth/sign-out", async (route) => {
      if (!failing) return route.fallback();
      failing = false;
      return route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "unavailable" } } });
    });
    await page.goto("/");
    await signIn(page, mfaEmail);
    for (let i = 0; i < 5; i++) {
      await page.getByLabel("6 位数字").fill("000000");
      await page.getByRole("button", { name: "验证" }).click();
      await expect(page.getByRole("alert")).toHaveText(/验证码不对/);
    }
    await page.getByLabel("6 位数字").fill("123456");
    await page.getByRole("button", { name: "验证" }).click();
    await expect(page.getByText("这次登录已经失效，请重新登录。")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("你仍在登录状态");
    await expect(page.getByLabel("6 位数字")).toHaveCount(0);
    await page.getByRole("button", { name: "重新登录" }).click();
    await expect(h1(page, "登录管理后台")).toBeVisible();
    await expect(page.getByText("上一次登录已经失效，请重新登录。")).toBeVisible();
  });

  test("a rate limit says how long to wait", async ({ page }) => {
    await mockAdmin(page);
    await page.goto("/sign-in");
    await signIn(page, limitedEmail);
    await expect(page.getByRole("alert")).toHaveText(/30 秒/);
  });

  test("someone who has not set up two-step verification can reach nothing until they do", async ({ page }) => {
    const state = await mockAdmin(page);
    await page.goto("/models");
    await signIn(page, knownEmail);
    await expect(h1(page, "绑定验证器")).toBeVisible();
    await expect(page.getByRole("img", { name: "两步验证的二维码" })).toBeVisible();
    await page.route(
      "**/auth/totp/setup",
      (route) => route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "unavailable" } } }),
      { times: 1 },
    );
    await page.goto("/users");
    await expect(h1(page, "绑定验证器")).toBeVisible();
    expect(state.log.filter((line) => line.startsWith("GET /users"))).toEqual([]);

    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByRole("button", { name: "重试" }).click();
    await expect(page.getByRole("img", { name: "两步验证的二维码" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByLabel("密码").fill(knownPassword);
    const code = page.getByLabel("验证器上显示的 6 位数字");
    const bind = page.getByRole("button", { name: "绑定", exact: true });
    await code.fill("000000");
    await bind.click();
    await expect(page.getByRole("alert")).toContainText("验证码不对");
    await code.fill("123456");
    await bind.click();

    // The new session moves the page on, and the recovery codes stay until they are kept.
    await expect(page.getByRole("dialog", { name: "保存你的恢复码" })).toBeVisible();
    await expect(page.getByRole("listitem").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "保存你的恢复码" })).toBeVisible();
    await page.getByRole("button", { name: "我已保存" }).click();
    // The gate returns to the page the visitor asked for before enrolling, which was /users, not the dashboard.
    await expect(h1(page, zhText("nav.users"))).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/users");
  });

  test("a session that ends while a page is open sends the user to sign in and back to that page", async ({ page }) => {
    const state = await mockAdmin(page);
    signedInAs(state, "mfa");
    // The shell's last count (the refunds, asked once the account's site is known) has its answer, so the next request
    // is the one the click makes.
    const counted = page.waitForResponse("**/api/admin/v1/payments/refunds?*");
    await page.goto("/users");
    await expect(page.getByText("user1@example.com")).toBeVisible();
    await counted;
    state.level = "none";
    await page.getByRole("link", { name: zhText("shell.nav.suppliers") }).click();
    await expect(h1(page, "登录管理后台")).toBeVisible();
    state.mfaEnabled = true;
    await signIn(page, mfaEmail);
    await page.getByLabel("6 位数字").fill("123456");
    await page.getByRole("button", { name: "验证" }).click();
    await expect(h1(page, zhText("upstream.title"))).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/suppliers");
  });
});

test.describe("permissions", () => {
  test("the sidebar offers only the pages the session holds a permission for", async ({ page }) => {
    const state = await mockAdmin(page);
    state.permissions = ["catalog.view", "pricing.view"];
    signedInAs(state, "mfa");
    await page.goto("/");
    await expect(h1(page, zhText("nav.models"))).toBeVisible();
    const nav = page.getByRole("navigation", { name: "主导航" });
    await expect(nav.getByRole("link")).toHaveText([zhText("shell.nav.models"), zhText("shell.nav.pricing")]);
    // The other groups have nothing this session may open, and the settings need sites.manage.
    await expect(nav.getByRole("group")).toHaveCount(1);
    const supply = nav.getByRole("group", { name: zhText("shell.groups.supply") });
    await expect(supply.getByRole("link", { name: zhText("shell.nav.models") })).toHaveAttribute("href", "/models");
    await expect(supply.getByRole("link", { name: zhText("shell.nav.models") })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(supply.getByRole("link", { name: zhText("shell.nav.pricing") })).toHaveAttribute("href", "/pricing");
    await expect(page.getByRole("link", { name: zhText("shell.nav.settings") })).toHaveCount(0);
    // Nor may it see alerts, so there is no bell.
    await expect(page.getByRole("button", { name: zhText("shell.alerts") })).toHaveCount(0);
    if (process.env.AXIOM_ADMIN_SHOTS) {
      await freeze(page);
      await page.screenshot({ path: `${process.env.AXIOM_ADMIN_SHOTS}/nav-desktop.png` });
    }
    // viewing is not managing: no creating buttons
    await expect(page.getByRole("button", { name: words("models.draft.open") })).toHaveCount(0);
    await expect(page.getByRole("button", { name: words("models.authors.add") })).toHaveCount(0);
  });

  test("the phone keeps its tabs and groups the remaining links in More", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = await mockAdmin(page);
    state.permissions = ["calls.search", "catalog.view", "pricing.view"];
    signedInAs(state, "mfa");
    await page.goto("/models");
    const tabs = page.getByRole("navigation", { name: "主导航" });
    // The first four of 仪表盘, 监控, 审批, 用户 and 记录 the session may open: only 记录 here.
    await expect(tabs.getByRole("link")).toHaveText([zhText("shell.tabs.calls")]);
    const more = tabs.getByRole("button", { name: zhText("shell.more") });
    await more.click();
    const sheet = page.getByRole("dialog", { name: zhText("shell.more") });
    const supply = sheet.getByRole("group", { name: zhText("shell.groups.supply") });
    await expect(supply.getByRole("link", { name: zhText("shell.nav.models") })).toHaveAttribute("href", "/models");
    await expect(sheet.getByRole("group", { name: zhText("shell.groups.records") }).getByRole("link")).toHaveText([
      zhText("shell.nav.calls"),
    ]);
    const pricing = supply.getByRole("link", { name: zhText("shell.nav.pricing") });
    await expect(pricing).toBeVisible();
    if (process.env.AXIOM_ADMIN_SHOTS) {
      await freeze(page);
      await page.screenshot({ path: `${process.env.AXIOM_ADMIN_SHOTS}/nav-phone.png` });
    }
    await pricing.click();
    await expect(h1(page, zhText("nav.pricing"))).toBeVisible();
    await expect(more).toHaveAttribute("aria-expanded", "false");
  });

  test("a session with no permission is told so, and a page it may not see says so", async ({ page }) => {
    const state = await mockAdmin(page);
    state.permissions = [];
    signedInAs(state, "mfa");
    await page.goto("/");
    await expect(h1(page, zhText("dashboard:noAccessTitle"))).toBeVisible();
    await page.goto("/suppliers");
    await expect(page.getByRole("heading", { name: "没有权限" })).toBeVisible();
    await expect(page.getByText("请联系站长授予权限。")).toBeVisible();
  });
});

type Held = { entered: Promise<void>; release: () => void };

// hold stops one request once it has entered the route, and says so, so a test reads the page only after the layer it
// means to check is the one on screen. Releasing it lets the request go on to the mock or the network.
async function hold(page: Page, pattern: string): Promise<Held> {
  let release = () => {};
  let entered = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  await page.route(pattern, async (route) => {
    entered();
    await held;
    await route.fallback();
  });
  return { entered: reached, release: () => release() };
}

test.describe("the four states of a view of data", () => {
  // A page area that is waiting still has a level-one heading. The three layers are held in load order, and each is
  // read only after the layer before it has left the screen, so the heading read is the one the layer under test owns.
  // Without that order the gate's loading heading could satisfy a later assertion before its request was even made
  // (#363). The requests are held until the heading is read, so this needs no sleep.
  test("the session, the page chunk and the page data each keep a level-one heading while they wait", async ({
    page,
  }) => {
    const state = await mockAdmin(page);
    signedInAs(state, "mfa");
    const session = await hold(page, "**/api/admin/v1/session");
    const chunk = await hold(page, "**/assets/models-*.js");
    const data = await hold(page, "**/api/admin/v1/models?*");
    const model = state.models[0];
    if (!model) {
      throw new Error("the mock has no model");
    }

    await page.goto("/models");

    await session.entered;
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(words("state.loading"));
    session.release();
    await page
      .getByRole("link", { name: zhText("shell.nav.models") })
      .first()
      .waitFor();

    await chunk.entered;
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(words("state.loading"));
    chunk.release();

    // The page's own heading is up while its list is still on its way.
    await data.entered;
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(zhText("nav.models"));
    data.release();

    await expect(page.getByRole("button", { name: model.slug, exact: true })).toBeVisible();
  });

  test("loading, empty and failing lists say what to do", async ({ page }) => {
    const state = await mockAdmin(page, "empty");
    signedInAs(state, "mfa");
    await page.goto("/users");
    await expect(page.getByRole("heading", { name: zhText("users.empty.title") })).toBeVisible();
    await page.getByRole("link", { name: zhText("shell.nav.suppliers") }).click();
    await expect(page.getByRole("heading", { name: zhText("upstream.channels.empty.title") })).toBeVisible();
    await page.goto("/mappings");
    await expect(page.getByRole("heading", { name: zhText("upstream.inbox.empty.title") })).toBeVisible();
    await page.getByRole("link", { name: zhText("shell.nav.pricing") }).click();
    await expect(page.getByRole("heading", { name: zhText("pricing.sale.empty") })).toBeVisible();
    await page.getByRole("tab", { name: zhText("pricing.tabs.rules") }).click();
    await expect(page.getByRole("heading", { name: zhText("pricing.empty.title") })).toBeVisible();
  });

  test("an address of something that is not there names the page so and offers home, not a retry", async ({ page }) => {
    const state = await mockAdmin(page);
    signedInAs(state, "mfa");
    // An account is a drawer over the users: the drawer says so, and the list stays.
    await page.goto(`/accounts/${acct(999)}`);
    await expect(page.getByRole("dialog").getByRole("heading", { name: "找不到要查看的内容" })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: "重试" })).toHaveCount(0);
    for (const path of [`/suppliers/${uuid(2, 999)}`]) {
      await page.goto(path);
      await expect(h1(page, "找不到要查看的内容")).toBeVisible();
      await expect(page).toHaveTitle("找不到要查看的内容 · Axiom");
      await expect(page.getByRole("button", { name: "重试" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "回到首页" })).toBeVisible();
    }
  });

  test("a server failure is retried, then shows its request ID, and retrying asks again", async ({ page }) => {
    const state = await mockAdmin(page);
    signedInAs(state, "mfa");
    let failing = true;
    await page.route("**/api/admin/v1/users*", (route) =>
      failing
        ? route.fulfill({
            status: 500,
            headers: { "X-Request-ID": "req-admin-7" },
            json: { error: { code: "internal", message: "internal" } },
          })
        : route.fallback(),
    );
    await page.goto("/users");
    await expect(page.getByText("req-admin-7")).toBeVisible({ timeout: 15_000 });
    failing = false;
    await page.getByRole("button", { name: "重试" }).click();
    await expect(page.getByText("user1@example.com")).toBeVisible();
  });
});
