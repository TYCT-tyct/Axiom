// @vitest-environment jsdom
import { beforeAll, expect, it, vi } from "vitest";
import enMe from "../locales/en/me";
import { i18n, renderInDom } from "../test-dom";
import Me from "./me";

const state = vi.hoisted(() => ({ session: {} as Record<string, unknown> }));

vi.mock("@axiom/app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@axiom/app")>()),
  useErrors: () => ({ message: () => "failed", field: () => undefined }),
  useSession: () => state.session,
  useSignOut: () => ({ isPending: false, mutate: vi.fn(), error: null }),
  useBeginTotp: () => ({ isPending: false, isError: false, mutate: vi.fn(), reset: vi.fn(), data: undefined }),
}));

beforeAll(async () => {
  await renderInDom(null).then(({ unmount }) => unmount());
  i18n.addResourceBundle("en", "admin", { me: enMe }, true, true);
});

const base = {
  user: { id: "user_1", email: "ops@example.com", invite_code: "abcdef" },
  account: "acct_1",
  level: "mfa",
  mfa_enabled: true,
  totp_enabled: true,
  csrf_token: "t",
  expires_at: "2026-12-04T10:30:00Z",
  permissions: [],
};

// The page reads what the session gives: the roles held, the codes left (marked when few), and nothing invented when an
// older node leaves a field out.
it.each([
  ["ten codes and a role", { platform_roles: ["admin"], recovery_codes_left: 10 }, ["Admin", "10 left"], ["only"]],
  [
    "few codes",
    { platform_roles: ["admin", "support"], recovery_codes_left: 2 },
    ["Admin, Support", "only 2 left"],
    [],
  ],
  ["no role and an older node", {}, ["No platform role", enMe.twoStep.codesDetail], ["left"]],
])("shows %s", async (_, fields, shown, absent) => {
  state.session = { ...base, ...fields };
  const { container, unmount } = await renderInDom(<Me />);
  const text = container.textContent ?? "";
  for (const s of shown) expect(text).toContain(s);
  for (const s of absent) expect(text).not.toContain(s);
  expect(text).toContain(enMe.twoStep.replace);
  await unmount();
});

it("marks few codes as a warning", async () => {
  state.session = { ...base, recovery_codes_left: 3 };
  const { container, unmount } = await renderInDom(<Me />);
  const warned = [...container.querySelectorAll("span")].find((e) => e.textContent === "only 3 left");
  expect(warned?.className).toMatch(/warn/);
  await unmount();
});
