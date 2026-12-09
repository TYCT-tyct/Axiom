// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderInDom, signedIn, typeInto } from "../test-dom";
import { Toasts } from "../toasts";
import ChannelsTab from "./channels-tab";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("../test-dom")).withAdminApi(original, api));
const permissions = vi.hoisted(() => ["suppliers.view", "suppliers.manage"]);
const session = vi.hoisted((): Record<string, unknown> => ({}));
vi.mock("@axiom/app", (original) => signedIn(original, permissions, session));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/">{children}</a>,
}));

type Supplier = AdminSchemas["Supplier"];
const account = (id: string, name: string, mode: Supplier["mode"], status: Supplier["status"]): Supplier => ({
  id,
  name,
  kind: mode === "relay" ? "newapi" : "openai",
  mode,
  origin: `https://${id}.example/v1`,
  upstream_account: "",
  native_unit: "usd",
  settlement_currency: "USD",
  status,
});
const north = account("north", "North", "relay", "active");
const harbor = account("harbor", "Harbor", "relay", "paused");
const pacific = account("pacific", "Pacific", "cloud", "active");
const suppliers = [north, harbor, pacific];
const group = (id: string) => ({ id, name: "default", upstream_ref: id, ratio: "1", selected: true, present: true });

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) });
const refusal = (status: number) => ({
  error: { error: { code: "conflict", message: "no" } },
  response: new Response(null, { status }),
});

afterEach(() => {
  for (const id of Object.keys(now)) delete now[id];
  delete session.confirm_by_name;
  for (const unmount of mounted.splice(0)) void unmount();
  vi.resetAllMocks();
});
const mounted: (() => Promise<void>)[] = [];

// The page with every read answered, but for an inbox summary given (a pending or failed reply) and a supplier whose
// detail fails.
// now is the status an account has at the server when its detail is read afresh, where it is not the listed one.
const now: Record<string, Supplier["status"]> = {};
async function page({
  inbox,
  unread,
  listed = suppliers,
}: {
  inbox?: Promise<unknown>;
  unread?: string;
  listed?: Supplier[];
} = {}) {
  api.GET.mockImplementation((path: string, init?: { params?: { path?: { supplier_id?: string } } }) => {
    if (path === "/api/admin/v1/suppliers") return Promise.resolve(ok({ data: listed, next_cursor: null }));
    if (path === "/api/admin/v1/suppliers/{supplier_id}") {
      const id = init?.params?.path?.supplier_id ?? "";
      if (id === unread) return Promise.resolve({ response: new Response(null, { status: 500 }) });
      const supplier = listed.find((one) => one.id === id);
      return Promise.resolve(
        ok({
          supplier: supplier && { ...supplier, status: now[id] ?? supplier.status },
          groups: [group(`${id}-g`)],
          credentials: [],
          unbound_keys: [],
          endpoints: [],
        }),
      );
    }
    if (path === "/api/admin/v1/supplier-inbox/summary") return inbox ?? Promise.resolve(ok({ total: 0, kinds: {} }));
    return Promise.resolve(ok({ data: [] }));
  });
  const { container, unmount } = await renderInDom(
    <>
      <ChannelsTab />
      <Toasts />
    </>,
  );
  mounted.push(unmount);
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  return container;
}

// The tick of the row that names the account (the common words are not loaded here, so the ticks' own labels are keys).
const tick = (container: HTMLElement, name: string) =>
  act(async () =>
    [...container.querySelectorAll("tbody tr")]
      .find((row) => row.textContent?.includes(name))
      ?.querySelector<HTMLButtonElement>("[role=checkbox]")
      ?.click(),
  );
const press = (root: ParentNode, text: string) =>
  act(async () => [...root.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text)?.click());
const dialog = () => document.querySelector("dialog") as HTMLDialogElement;

it("lists the accounts in the three sections under one header, an empty one saying so", async () => {
  const container = await page();
  const heads = [...container.querySelectorAll("th[scope=colgroup]")].map((th) => th.textContent);
  expect(heads).toEqual(["Relay2", "Custom APINone yet", "Cloud vendor1"]);
  expect(container.querySelectorAll("thead tr").length).toBe(1);
  expect(container.textContent).toContain("north.example");
});

it("leaves the removed accounts out of the list and its count until asked for them", async () => {
  const container = await page({ listed: [...suppliers, account("old", "Old", "direct", "removed")] });
  expect(container.textContent).not.toContain("Old");
  expect(container.textContent).toContain("Relays 2, custom APIs 0, cloud vendors 1");
  await press(container, "1 removed");
  expect(container.textContent).toContain("old.example");
  expect(container.textContent).not.toContain("north.example");
});

it("pauses only the picked accounts taking traffic, one request each under its own key", async () => {
  const container = await page();
  await tick(container, "North");
  await tick(container, "Harbor");
  await tick(container, "Pacific");
  await press(container, "Pause traffic");
  const form = dialog();
  expect(form.textContent).toContain("North、Pacific");
  expect(form.textContent).toContain("Harbor take no traffic");
  api.PUT.mockImplementation(() => Promise.resolve(ok(north)));
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Maintenance");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(api.PUT).toHaveBeenCalledTimes(2));
  const sent = api.PUT.mock.calls.map(([, init]) => init);
  expect(sent.map((init) => [init.params.path.supplier_id, init.body.status])).toEqual([
    ["north", "paused"],
    ["pacific", "paused"],
  ]);
  expect(new Set(sent.map((init) => init.params.header["Idempotency-Key"])).size).toBe(2);
});

// The platform asks for no typed name here (session.confirm_by_name absent), so a removal is sent with the reason alone.
it("removes the picked accounts not yet removed, one request each, without a typed name", async () => {
  const container = await page();
  await tick(container, "North");
  await tick(container, "Harbor");
  await press(container, "Remove");
  const form = dialog();
  expect(form.textContent).toContain("North、Harbor");
  expect(form.querySelector("input[name=confirm]")).toBeNull();
  api.POST.mockImplementation(() => Promise.resolve(ok({ ...north, status: "removed" })));
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Leaving them");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(api.POST).toHaveBeenCalledTimes(2));
  expect(api.POST.mock.calls.map(([path, init]) => [path, init.params.path.supplier_id])).toEqual([
    ["/api/admin/v1/suppliers/{supplier_id}/removal", "north"],
    ["/api/admin/v1/suppliers/{supplier_id}/removal", "harbor"],
  ]);
  expect(new Set(api.POST.mock.calls.map(([, init]) => init.params.header["Idempotency-Key"])).size).toBe(2);
  // what moves to other lines is said beside what removing clears
  expect(form.textContent).toContain("Their requests move to the other lines of their routes.");
  expect(form.textContent).toContain("Removing cannot be undone");
});

// On a platform that asks for names, the bulk removal asks for the names of the accounts it removes, not one other.
it("asks for the removed accounts' names when the platform asks for names", async () => {
  session.confirm_by_name = true;
  const container = await page();
  await tick(container, "North");
  await press(container, "Remove");
  const form = dialog();
  const name = form.querySelector("input[name=confirm]") as HTMLInputElement;
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Leaving it");
  await typeInto(name, "Harbor");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  expect(api.POST).not.toHaveBeenCalled();
  api.POST.mockImplementation(() => Promise.resolve(ok({ ...north, status: "removed" })));
  await typeInto(name, "North");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
});

it("undoes a pause only for the accounts it paused, not one another admin had paused by then", async () => {
  const container = await page();
  await tick(container, "North");
  await tick(container, "Pacific");
  await press(container, "Pause traffic");
  const form = dialog();
  // Another admin pauses North after the dialog opened: the pause then does nothing to it, and the server answers alike.
  now.north = "paused";
  api.PUT.mockImplementation((_, init) => Promise.resolve(ok({ ...north, status: init.body.status })));
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Maintenance");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  const undoButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>("[role=status] button")].find((b) => b.textContent === "Undo");
  await vi.waitFor(() => expect(undoButton()).toBeDefined());
  expect(api.PUT.mock.calls.map(([, init]) => init.params.path.supplier_id)).toEqual(["pacific"]);
  // The one it left alone is not counted as paused, and is named.
  const said =
    [...document.querySelectorAll("[role=status]")].find((one) => one.querySelector("button"))?.textContent ?? "";
  expect(said).toContain("1 upstream accounts paused");
  expect(said).toContain("Not paused, no longer taking traffic: North");
  api.PUT.mockClear();
  await act(async () => undoButton()?.click());
  await vi.waitFor(() => expect(api.PUT).toHaveBeenCalledTimes(1));
  expect(api.PUT.mock.calls.map(([, init]) => [init.params.path.supplier_id, init.body.status])).toEqual([
    ["pacific", "active"],
  ]);
});

it("tells each account's key results from a replayed answer of a test", async () => {
  const container = await page();
  await tick(container, "North");
  await press(container, "Test");
  const checks = [{ outcome: "passed" }, { outcome: "failed", cause: "quota_exhausted" }];
  api.POST.mockResolvedValue({
    data: { data: checks, skipped: 0 },
    response: new Response(null, { status: 201, headers: { "Idempotency-Replayed": "true" } }),
  });
  const form = dialog();
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Check");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("North: 1 keys work, 1 keys are out of quota"));
});

it("goes on past an account the server turns down and says so", async () => {
  const container = await page();
  await tick(container, "North");
  await tick(container, "Pacific");
  await press(container, "Test");
  const checks = [
    { outcome: "passed" },
    { outcome: "failed", cause: "quota_exhausted" },
    { outcome: "failed", cause: "credential_rejected" },
  ];
  api.POST.mockResolvedValueOnce(refusal(409)).mockResolvedValueOnce(ok({ data: checks, skipped: 0 }, 201));
  const form = dialog();
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Check");
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(
      "Pacific: 1 keys work, 1 keys are out of quota, 1 keys were refused. Not done, still picked: North (failed)",
    ),
  );
  expect(api.POST.mock.calls.map(([, init]) => init.body.supplier_id)).toEqual(["north", "pacific"]);
  const picked = [...container.querySelectorAll("tbody tr")].filter(
    (row) => row.querySelector("[role=checkbox]")?.getAttribute("aria-checked") === "true",
  );
  expect(picked.map((row) => row.textContent?.includes("North"))).toEqual([true]);
});

it.each([
  ["while the summary is read", new Promise(() => {}), "Nothing to do", false],
  [
    "when it could not be read",
    Promise.resolve({ response: new Response(null, { status: 500 }) }),
    "could not be read",
    true,
  ],
  ["when the server says none", Promise.resolve(ok({ total: 0, kinds: {} })), "Nothing to do", true],
])(
  "says what waits only as the server does: %s",
  async (_, inbox, words, shown) => {
    const container = await page({ inbox });
    await act(async () => {});
    // A failed read is told after the query's own retries.
    if (shown) await vi.waitFor(() => expect(container.textContent).toContain(words), { timeout: 15_000 });
    else expect(container.textContent).not.toContain(words);
  },
  20_000,
);

it("shows an account's lines as unknown until its detail is read", async () => {
  const container = await page({ unread: "north" });
  const row = (name: string) => [...container.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes(name));
  await vi.waitFor(() => expect(row("Pacific")?.textContent).toContain("1 / 1"));
  expect(row("North")?.textContent).toContain("—");
  expect(row("North")?.textContent).not.toContain("0 / ");
});

it("sends nothing and says why when the action applies to none picked", async () => {
  const container = await page();
  await tick(container, "Pacific");
  await press(container, "Sync");
  expect(document.querySelector("dialog")).toBeNull();
  expect(document.body.textContent).toContain("None of these accounts is synced");
  expect(api.POST).not.toHaveBeenCalled();
});

it("offers no ticks to a session that may not change upstreams", async () => {
  permissions.splice(0, permissions.length, "suppliers.view");
  const container = await page();
  expect(container.querySelector("[role=checkbox]")).toBeNull();
  permissions.splice(0, permissions.length, "suppliers.view", "suppliers.manage");
});
