// @vitest-environment jsdom
import { ApiError } from "@axiom/api";
import type { Selection } from "@axiom/ui";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderInDom } from "../test-dom";
import { BulkSignIn } from "./bulk-sign-in";
import type { User } from "./user-list";
import { UserActions } from "./users-tab";

const put = vi.fn();
const say = vi.fn();

vi.mock("@axiom/api", async (original) => ({
  ...(await original<typeof import("@axiom/api")>()),
  adminApi: { PUT: (...args: unknown[]) => put(...args), GET: () => new Promise(() => {}) },
  unwrapEmptyChange: async (call: Promise<unknown>) => {
    await call;
    return { data: null, replayed: false };
  },
}));
vi.mock("@axiom/app", async (original) => ({
  ...(await original<typeof import("@axiom/app")>()),
  useSession: () => ({ user: { id: "me" }, account: "acct_1", permissions: ["users.manage"] }),
}));
vi.mock("../toasts", () => ({ say: (...args: unknown[]) => say(...args) }));

const user = (id: string, extra: Partial<User> = {}) =>
  ({
    id,
    account_id: `acct_${id}`,
    email: `${id}@example.com`,
    status: "active",
    sign_in_disabled: false,
    ...extra,
  }) as unknown as User;

const selection = (users: User[]): Selection => ({
  keys: new Set(users.map((u) => u.id)),
  toggle: vi.fn(),
  set: vi.fn(),
  clear: vi.fn(),
});

const button = (container: HTMLElement, name: string) =>
  [...container.ownerDocument.querySelectorAll("button")].find((b) => b.textContent === name);
// A press, and the writes it starts one after another (each its own request), answered before the next line looks.
const press = (b: HTMLElement | undefined) =>
  act(async () => {
    b?.click();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

beforeEach(() => {
  // A dialog left in the page by an earlier test would answer the buttons looked up by their words.
  document.body.replaceChildren();
  put.mockReset();
  say.mockReset();
});

// The design's bulk stop (批量停用会跳过自己; 选中的人都已经是那个状态时只提示一句): the operator is never written to, a
// user already stopped is not written again, and each write has a key of its own.
it("stops the sign-in of those it reaches, one write each, and leaves the operator and the stopped out", async () => {
  put.mockResolvedValue({});
  const picked = [user("alice"), user("me"), user("bob", { sign_in_disabled: true }), user("carol")];
  const chosen = selection(picked);
  const { container, unmount } = await renderInDom(<BulkSignIn picked={picked} selection={chosen} />);
  await press(button(container, "Disable sign-in"));
  const dialog = container.ownerDocument.querySelector("dialog");
  expect(dialog?.textContent).toContain("Stop sign-in for 2 users");
  expect(dialog?.textContent).toContain("Skipped: you, 1 already stopped.");
  await press([...(dialog?.querySelectorAll("button") ?? [])].at(-1));
  const calls = put.mock.calls.map(([, options]) => options);
  expect(calls.map((o) => o.params.path.user_id)).toEqual(["alice", "carol"]);
  expect(calls.every((o) => o.body.disabled === true)).toBe(true);
  expect(new Set(calls.map((o) => o.params.header["Idempotency-Key"])).size).toBe(2);
  expect(dialog?.textContent).toContain("Sign-in stopped for 2 users");
  expect(chosen.clear).not.toHaveBeenCalled();
  await press(button(container, "Close"));
  expect(chosen.clear).toHaveBeenCalledOnce();
  await unmount();
});

it("says what the server refused in plain words and keeps the others", async () => {
  put.mockImplementation(async (_: string, options: { params: { path: { user_id: string } } }) => {
    if (options.params.path.user_id === "bob") {
      throw new ApiError(409, "req", { body: { error: { code: "last_admin" } } });
    }
  });
  const picked = [user("alice"), user("bob")];
  const { container, unmount } = await renderInDom(<BulkSignIn picked={picked} selection={selection(picked)} />);
  await press(button(container, "Disable sign-in"));
  const dialog = container.ownerDocument.querySelector("dialog");
  await press([...(dialog?.querySelectorAll("button") ?? [])].at(-1));
  expect(dialog?.textContent).toContain("Sign-in stopped for 1 user");
  // The words of the code come from the common messages (errors.last_admin), which these tests do not load.
  expect(dialog?.textContent).toContain("bob@example.com: errors.last_admin");
  await unmount();
});

// Two people may share a name: every line of the result, done or refused, names the account by its email too.
it("names each user of the result by name and email", async () => {
  put.mockImplementation(async (_: string, options: { params: { path: { user_id: string } } }) => {
    if (options.params.path.user_id === "bob2") {
      throw new ApiError(409, "req", { body: { error: { code: "last_admin" } } });
    }
  });
  const picked = [user("bob1", { display_name: "Bob" }), user("bob2", { display_name: "Bob" })];
  const { container, unmount } = await renderInDom(<BulkSignIn picked={picked} selection={selection(picked)} />);
  await press(button(container, "Disable sign-in"));
  const dialog = container.ownerDocument.querySelector("dialog");
  await press([...(dialog?.querySelectorAll("button") ?? [])].at(-1));
  const lines = [...(dialog?.querySelectorAll("li") ?? [])].map((li) => li.textContent);
  expect(lines).toEqual(["Bob (bob1@example.com)", "Bob (bob2@example.com): errors.last_admin"]);
  await unmount();
});

it("only says so, and opens nothing, when everyone picked is already in the state", async () => {
  const picked = [user("alice", { sign_in_disabled: true }), user("bob", { sign_in_disabled: true })];
  const { container, unmount } = await renderInDom(<BulkSignIn picked={picked} selection={selection(picked)} />);
  await press(button(container, "Disable sign-in"));
  expect(say).toHaveBeenCalledWith("Everyone picked already has sign-in stopped.");
  expect(container.ownerDocument.querySelector("dialog")).toBeNull();
  expect(put).not.toHaveBeenCalled();
  await unmount();
});

// The design's 不能停用自己: on one's own row the button is grey, and its words say why.
it.each([
  ["me", true],
  ["alice", false],
])("the drawer of %s has its sign-in button greyed: %s", async (id, denied) => {
  const { container, unmount } = await renderInDom(<UserActions user={user(id)} />);
  const stop = button(container, "Disable sign-in") as HTMLButtonElement;
  expect(stop.disabled).toBe(denied);
  await unmount();
});
