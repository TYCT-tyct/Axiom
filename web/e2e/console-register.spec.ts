import { expect, type Page, type Route, test } from "@playwright/test";
import { mockConsole } from "./console-api.ts";
import { demoDocuments, goodInvite, type MockState } from "./console-data.ts";
import { goodEmailCode, newEmail } from "./mail-links.ts";
import { breaks } from "./mock.ts";

// Registration against the mocked API, whose register and sendRegistrationCode answer as the server's do (console-api.ts):
// one form, whose answer signs the user in and lands in the console.

test.use({ timezoneId: "Asia/Shanghai" });

const password = "a long password nobody guesses";

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

const refused = (status: number, code: string, headers?: Record<string, string>) => ({
  status,
  headers,
  json: { error: { code, message: code } },
});

// the address field's label is a prefix of the email code's, so it is matched whole
const emailField = (page: Page) => page.getByLabel("邮箱", { exact: true });
const registerButton = (page: Page) => page.getByRole("button", { name: "注册", exact: true });

async function inviteForm(page: Page, email = "new@example.com", secret = password) {
  await page.goto(`/console/register?invite=${goodInvite}`);
  await expect(heading(page, "注册")).toBeVisible();
  await emailField(page).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(secret);
  await registerButton(page).click();
}

const siteOf = (state: MockState, registration: "open" | "invite", emailVerification = false) => {
  state.site = { ...state.site, registration, email_verification: emailVerification };
};

const registrations = (page: Page) => {
  const sent: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/auth/register")) sent.push(request.postDataJSON());
  });
  return sent;
};

test.describe("registration", () => {
  test("an invite link's code fills the field and is kept; registering signs in and lands in the console", async ({
    page,
  }) => {
    await mockConsole(page);
    const sent = registrations(page);
    await page.goto(`/console/register?invite=${goodInvite}`);
    await expect(heading(page, "注册")).toBeVisible();
    await expect(page.getByLabel("邀请码（必填）")).toHaveValue(goodInvite);
    await expect(page.getByText("来自邀请链接")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("axiom.invite"))).toContain(goodInvite);
    await emailField(page).fill(newEmail);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await registerButton(page).click();
    await expect(heading(page, "概览")).toBeVisible();
    expect(sent).toEqual([expect.objectContaining({ email: newEmail, invite_code: goodInvite })]);
  });

  test("an invite-only site asks for the code, and says so when it is left empty", async ({ page }) => {
    await mockConsole(page);
    await page.goto("/console/register");
    await expect(heading(page, "注册")).toBeVisible();
    await emailField(page).fill(newEmail);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await registerButton(page).click();
    await expect(page.getByLabel("邀请码（必填）")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveText("请填写邀请码。");
  });

  test("an open site registers without a code, which the field says is optional", async ({ page }) => {
    siteOf(await mockConsole(page), "open");
    const sent = registrations(page);
    await page.goto("/console/register");
    await expect(heading(page, "注册")).toBeVisible();
    await expect(page.getByLabel("邀请码（选填）")).toHaveValue("");
    await expect(page.getByText("来自邀请链接")).toHaveCount(0);
    await emailField(page).fill(newEmail);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await registerButton(page).click();
    await expect(heading(page, "概览")).toBeVisible();
    expect(sent).toEqual([expect.not.objectContaining({ invite_code: expect.anything() })]);
  });

  // a code that is given is never ignored, whatever the site's mode
  for (const mode of ["open", "invite"] as const) {
    test(`on a ${mode} site, a code that cannot be used is said at the code field, until it is edited`, async ({
      page,
    }) => {
      siteOf(await mockConsole(page), mode);
      await page.goto("/console/register?invite=NO-SUCH-CODE");
      await expect(heading(page, "注册")).toBeVisible();
      await emailField(page).fill(newEmail);
      await page.getByLabel("密码", { exact: true }).fill(password);
      await registerButton(page).click();
      const field = page.getByLabel("邀请码");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(page.getByRole("alert")).toHaveText(/邀请码无效/);
      await expect(emailField(page)).not.toHaveAttribute("aria-invalid", "true");
      await field.fill(goodInvite);
      await expect(page.getByRole("alert")).toHaveCount(0);
      await registerButton(page).click();
      await expect(heading(page, "概览")).toBeVisible();
    });
  }

  test("a site that publishes terms is registered with only once they are accepted", async ({ page }) => {
    const state = await mockConsole(page);
    state.legal = demoDocuments();
    await page.goto(`/console/register?invite=${goodInvite}`);
    await expect(heading(page, "注册")).toBeVisible();
    await emailField(page).fill(newEmail);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await expect(page.getByRole("region", { name: "服务条款" })).toBeVisible();
    await expect(registerButton(page)).toBeDisabled();
    await page.getByLabel("我已阅读并同意上述服务条款和隐私政策。").check();
    await registerButton(page).click();
    await expect(heading(page, "概览")).toBeVisible();
  });

  test("a closed site offers no form, only the way to sign in", async ({ page }) => {
    const state = await mockConsole(page);
    state.site = { ...state.site, registration: "closed" };
    await page.goto("/console/register");
    await expect(page.getByText("本站目前不开放注册。")).toBeVisible();
    await expect(registerButton(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "去登录" })).toBeVisible();
  });
});

test.describe("registration on a site that verifies addresses", () => {
  const withCode = async (page: Page) => {
    siteOf(await mockConsole(page), "open", true);
    await page.goto("/console/register");
    await expect(heading(page, "注册")).toBeVisible();
    await emailField(page).fill(newEmail);
    await page.getByLabel("密码", { exact: true }).fill(password);
  };

  test("sending the code starts the countdown before another may be sent", async ({ page }) => {
    await withCode(page);
    await page.getByRole("button", { name: "发送验证码" }).click();
    const resend = page.getByRole("button", { name: /秒后可重新发送/ });
    await expect(resend).toBeDisabled();
    await expect(page.getByRole("status").filter({ hasText: "验证码已发到这个邮箱" })).toBeVisible();
  });

  test("a wrong code is said at the code field, and the right one registers", async ({ page }) => {
    await withCode(page);
    await page.getByRole("button", { name: "发送验证码" }).click();
    await expect(page.getByRole("button", { name: /秒后可重新发送/ })).toBeDisabled();
    const code = page.getByLabel("邮箱验证码");
    await code.fill("000000");
    await registerButton(page).click();
    await expect(code).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveCount(1);
    await expect(emailField(page)).not.toHaveAttribute("aria-invalid", "true");
    await code.fill(goodEmailCode);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await registerButton(page).click();
    await expect(heading(page, "概览")).toBeVisible();
  });

  test("a code never sent is said at the code field as having run out", async ({ page }) => {
    await withCode(page);
    await page.getByLabel("邮箱验证码").fill(goodEmailCode);
    await registerButton(page).click();
    await expect(page.getByLabel("邮箱验证码")).toHaveAttribute("aria-invalid", "true");
  });

  test("a send refused as too soon counts the server's wait down", async ({ page }) => {
    await withCode(page);
    await page.route("**/api/console/v1/auth/register/code", (route: Route) =>
      route.fulfill(refused(429, "rate_limited", { "Retry-After": "45" })),
    );
    await page.getByRole("button", { name: "发送验证码" }).click();
    await expect(page.getByRole("button", { name: /4[45] 秒后可重新发送/ })).toBeDisabled();
    await expect(page.getByLabel("邮箱验证码")).not.toHaveAttribute("aria-invalid", "true");
  });
});

test.describe("registration by an invite link", () => {
  test("a password outside 12 to 256 characters is said at the field, and editing it clears that", async ({ page }) => {
    await mockConsole(page);
    await page.goto(`/console/register?invite=${goodInvite}`);
    await expect(heading(page, "注册")).toBeVisible();
    await page.getByLabel("邮箱").fill("new@example.com");
    const field = page.getByLabel("密码", { exact: true });
    await field.fill("😀".repeat(11));
    await page.getByRole("button", { name: "注册", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("密码要 12 到 256 个字符。");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await field.press("x");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  });

  test("a limit is the form's to say, not a field's", async ({ page }) => {
    await mockConsole(page);
    await page.route("**/api/console/v1/auth/register", (route) =>
      route.fulfill({
        status: 429,
        headers: { "Retry-After": "30" },
        json: { error: { code: "rate_limited", message: "rate_limited" } },
      }),
    );
    await page.goto(`/console/register?invite=${goodInvite}`);
    await expect(heading(page, "注册")).toBeVisible();
    await page.getByLabel("邮箱").fill("new@example.com");
    await page.getByLabel("密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "注册", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(/30 秒/);
    await expect(page.getByRole("button", { name: "注册", exact: true })).toBeDisabled();
    for (const name of ["邀请码", "邮箱"]) {
      await expect(page.getByLabel(name)).not.toHaveAttribute("aria-invalid", "true");
    }
  });

  test("a refusal naming two fields is cleared field by field", async ({ page }) => {
    await mockConsole(page);
    const two = breaks("/email");
    two.json.error.fields.push({ pointer: "/password", message: "invalid" });
    await page.route("**/api/console/v1/auth/register", (route) => route.fulfill(two), { times: 1 });
    await inviteForm(page, "ab", "short");
    const email = page.getByLabel("邮箱");
    const secret = page.getByLabel("密码", { exact: true });
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(secret).toHaveAttribute("aria-invalid", "true");
    await email.press("x");
    await expect(email).not.toHaveAttribute("aria-invalid", "true");
    await expect(secret).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveText("密码要 12 到 256 个字符。");
  });

  test("a field left empty after the form's refusal is said at the field alone", async ({ page }) => {
    await mockConsole(page);
    await page.route("**/api/console/v1/auth/register", (route) => route.fulfill(refused(403, "origin_rejected")), {
      times: 1,
    });
    await inviteForm(page);
    await expect(page.getByRole("alert")).toHaveCount(1);
    await page.getByLabel("密码", { exact: true }).fill("");
    await page.getByRole("button", { name: "注册", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveText("请填写密码。");
  });

  test("an account made whose session does not hold says it is made, and is never registered again", async ({
    page,
  }) => {
    await mockConsole(page);
    let registers = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/auth/register")) registers += 1;
    });
    // the registration answers 201, but the browser keeps no session
    await page.route("**/api/console/v1/session", (route) => route.fulfill(refused(401, "unauthenticated")));
    await inviteForm(page);
    await expect(heading(page, "账户已创建")).toBeFocused();
    await expect(page.getByRole("button", { name: "注册", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "登录" })).toBeVisible();
    expect(registers).toBe(1);
  });

  // any 5xx, or no answer, on the registration may have made the account
  for (const [name, answer] of [
    ["no answer", null],
    ["a 502 without the contract's error", { status: 502, body: "Bad Gateway" }],
    ["the contract's 503", { status: 503, json: { error: { code: "unavailable", message: "unavailable" } } }],
  ] as const) {
    test(`a registration met with ${name} may have made the account, and offers both ways on`, async ({ page }) => {
      await mockConsole(page);
      await page.route("**/api/console/v1/auth/register", (route: Route) =>
        answer ? route.fulfill(answer) : route.abort(),
      );
      await page.goto(`/console/register?invite=${goodInvite}`);
      await expect(heading(page, "注册")).toBeVisible();
      await expect(page.getByLabel("邀请码")).toHaveAttribute("autocapitalize", "none");
      // written the way a password manager may, without a word to the page: the address sent is kept all the same
      await page.getByLabel("邮箱").evaluate((field: HTMLInputElement) => {
        field.value = "new@example.com";
      });
      await page.getByLabel("密码", { exact: true }).fill(password);
      await page.getByRole("button", { name: "注册", exact: true }).click();
      await expect(heading(page, "不确定是否已注册")).toBeVisible();
      await expect(page.getByRole("link", { name: "登录" })).toBeVisible();
      await page.getByRole("button", { name: "重新注册" }).click();
      await expect(heading(page, "注册")).toBeVisible();
      await expect(page.getByLabel("邮箱")).toHaveValue("new@example.com");
      await expect(page.getByRole("alert")).toHaveCount(0);
    });
  }
});
