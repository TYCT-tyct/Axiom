// @vitest-environment jsdom
import type { Schemas } from "@axiom/api";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { press, render, settle, setUpBoardPages, submit } from "../testing";
import ManagementKeys from "./management-keys";

type Key = Schemas["Key"];

// What the mocked console answers and records: the management keys, the list's queries, what the page created and
// revoked, and the permissions the session holds.
const api = vi.hoisted(() => ({
  keys: [] as Key[],
  asked: [] as unknown[],
  created: [] as Record<string, unknown>[],
  removed: [] as string[],
  permissions: new Set<string>(),
}));

const aKey = (over: Partial<Key> = {}): Key => ({
  id: "key_1",
  kind: "management",
  name: "deploy-script",
  prefix: "sk-ax-v1-",
  last4: "4e01",
  workspace_id: "ws_1",
  created_at: "2026-10-01T00:00:00Z",
  expires_at: "2099-01-01T00:00:00Z",
  disabled: false,
  ...over,
});

vi.mock("@axiom/api", async (importOriginal) => {
  const { answer, mockClient } = await import("../testing");
  return mockClient(importOriginal, {
    GET: (path: string, options?: { params?: { query?: unknown } }) => {
      if (path !== "/api/console/v1/keys") {
        return answer(503, "unavailable");
      }
      api.asked.push(options?.params?.query);
      return answer(200, { data: api.keys, filters: { kind: "management" } });
    },
    POST: (_path: string, options?: { body: Record<string, unknown> }) => {
      api.created.push(options?.body ?? {});
      return answer(200, { key: aKey({ name: String(options?.body.name) }), secret: "sk-the-only-time" });
    },
    DELETE: (_path: string, options?: { params: { path: { key_id: string } } }) => {
      api.removed.push(options?.params.path.key_id ?? "");
      return answer(200, undefined);
    },
  });
});

vi.mock("@axiom/app", async (importOriginal) =>
  (await import("../testing")).sessionWith(importOriginal, (permission) => api.permissions.has(permission)),
);

setUpBoardPages();

beforeEach(() => {
  api.keys = [aKey()];
  api.asked = [];
  api.created = [];
  api.removed = [];
  api.permissions = new Set(["api_keys.view", "api_keys.manage"]);
});

it("lists only the management keys it asked for, with what they can do and when they end", async () => {
  const { container } = await render(<ManagementKeys />);
  expect(api.asked[0]).toMatchObject({ kind: "management" });
  const text = container.textContent ?? "";
  expect(text).toContain("deploy-script");
  expect(text).toContain("sk-ax-v1-…4e01");
  expect(text).toContain("keys.management.abilities");
  expect(text).toContain("keys.management.compare.cannot1");
  expect(text).toContain("/api/v1/keys");
});

it("offers nothing to change to a session that may only view", async () => {
  api.permissions = new Set(["api_keys.view"]);
  const { container } = await render(<ManagementKeys />);
  expect(container.textContent).toContain("deploy-script");
  expect(container.textContent).not.toContain("keys.management.create");
  expect(container.querySelector("[aria-label^='keys.management.revokeNamed']")).toBeNull();
});

it("says why when the session may not view keys, and asks for none", async () => {
  api.permissions = new Set();
  const { container } = await render(<ManagementKeys />);
  expect(container.textContent).toContain("keys.management.noPermission.title");
  expect(api.asked).toHaveLength(0);
});

it("has an empty state that offers the first key", async () => {
  api.keys = [];
  const { container } = await render(<ManagementKeys />);
  expect(container.textContent).toContain("keys.management.empty.title");
  expect(container.textContent).toContain("keys.management.create");
});

// A management key must expire: the form refuses before asking, and the key's text is shown once without the guide to
// calling models, which it cannot do.
it("makes a management key with an expiry and shows its text once", async () => {
  const { container } = await render(<ManagementKeys />);
  await press(container, "keys.management.create");
  const form = document.querySelector("dialog form") as HTMLFormElement;
  await act(async () => {
    (form.querySelector('input[name="name"]') as HTMLInputElement).value = "ci";
  });
  await submit(form);
  expect(api.created).toHaveLength(0);
  expect(document.body.textContent).toContain("keys.form.expiresRequired");

  await act(async () => {
    (form.querySelector('input[name="expires_at"]') as HTMLInputElement).value = "2099-01-02T03:04";
  });
  await submit(form);
  expect(api.created).toEqual([
    expect.objectContaining({ name: "ci", kind: "management", expires_at: new Date("2099-01-02T03:04").toISOString() }),
  ]);
  const dialog = document.querySelector("dialog") as HTMLElement;
  expect(dialog.textContent).toContain("sk-the-only-time");
  expect(dialog.textContent).not.toContain("keys.guide.title");
});

it("revokes a management key after asking", async () => {
  const { container } = await render(<ManagementKeys />);
  await press(container, "keys.management.revokeNamed");
  expect(api.removed).toHaveLength(0);
  await press(document.body, "keys.management.revoke.confirm");
  await settle();
  expect(api.removed).toEqual(["key_1"]);
});
