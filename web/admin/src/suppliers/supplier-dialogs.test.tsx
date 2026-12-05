// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderInDom, signedIn, typeInto, withAdminApi } from "../test-dom";
import { CostRatioDialog } from "./dialogs";
import GroupsTab from "./groups-tab";
import { AddKeysDialog, ConnectGroupDialog } from "./supplier-dialogs";
import SupplierKeysTab from "./supplier-keys-tab";
import SyncTab from "./sync-tab";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock("@axiom/api", (original) => withAdminApi(original, api));
const permissions = vi.hoisted(() => ["suppliers.manage"]);
vi.mock("@axiom/app", (original) => signedIn(original, permissions));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
}));

const supplier = {
  id: "supplier-1",
  name: "Example",
  kind: "compatible",
  mode: "direct",
  origin: "https://example.test",
  native_unit: "usd",
  settlement_currency: "USD",
  status: "active",
  upstream_account: "",
} satisfies AdminSchemas["Supplier"];
const relay = { ...supplier, mode: "relay" as const };
const group = { id: "g1", name: "Standard", upstream_ref: "1", ratio: "0.8", selected: true, present: true };
const other = { ...group, id: "g2", name: "Premium", selected: false };

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
  permissions.splice(0, permissions.length, "suppliers.manage");
});

async function dialog(node: React.ReactNode) {
  const { unmount } = await renderInDom(node);
  mounted.push(unmount);
  return document.querySelector("dialog") as HTMLDialogElement;
}

const field = (form: HTMLElement, name: string) =>
  form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name=${name}]`) as
    | HTMLInputElement
    | HTMLTextAreaElement;
const button = (form: HTMLElement, text: string) =>
  [...form.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const submit = (form: HTMLElement) =>
  act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
const reason = (form: HTMLElement) =>
  form.querySelector<HTMLTextAreaElement>("textarea:not([name])") as HTMLTextAreaElement;
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const emptyPage = { data: [], next_cursor: null };
const detail = { supplier, groups: [group], credentials: [], unbound_keys: [], endpoints: [] };

it.each([
  ["direct", true],
  ["cloud", true],
  ["direct", false],
  ["cloud", false],
] as const)("shows the %s cost ratio and controls editing by permission (%s)", async (mode, manage) => {
  if (!manage) permissions.length = 0;
  const { container, unmount } = await renderInDom(
    <GroupsTab detail={{ ...detail, supplier: { ...supplier, mode } }} />,
  );
  mounted.push(unmount);
  expect(container.querySelector("table")?.textContent).toContain("Cost ratio");
  expect(container.querySelector("table")?.textContent).toContain(group.ratio);
  const edit = button(container, "Edit cost ratio");
  expect(Boolean(edit)).toBe(manage);
  if (edit) {
    await act(async () => edit.click());
    expect(field(document.querySelector("dialog") as HTMLDialogElement, "ratio").value).toBe(group.ratio);
  }
});

it.each([
  [403, "state.forbiddenTitle"],
  [422, "state.errorTitle"],
] as const)("shows the loading and %s states of the supplier's credentials", async (status, title) => {
  const reply = deferred<{ response: Response }>();
  api.GET.mockImplementation((path) =>
    path === "/api/admin/v1/supplier-credentials" ? reply.promise : Promise.resolve(ok(emptyPage)),
  );
  const { container, unmount } = await renderInDom(<SupplierKeysTab detail={detail} />);
  mounted.push(unmount);
  // The loading look comes only after its quiet first moments.
  await vi.waitFor(() => expect(container.querySelector("[role=status]")?.textContent).toContain("state.loading"));
  await act(async () => reply.resolve({ response: new Response(null, { status }) }));
  await vi.waitFor(() => expect(container.textContent).toContain(title));
});

it("shows a failure to load the supplier's reconciliation", async () => {
  api.GET.mockImplementation((path) =>
    Promise.resolve(
      path.endsWith("/reconciliation") ? { response: new Response(null, { status: 422 }) } : ok(emptyPage),
    ),
  );
  const { container, unmount } = await renderInDom(<SyncTab detail={{ ...detail, supplier: relay }} />);
  mounted.push(unmount);
  await vi.waitFor(() => expect(container.textContent).toContain("state.errorTitle"));
});

it.each(["0.000001", "10", "1.234567"])(
  "shows the old and proposed ratios and saves %s with a reason",
  async (ratio) => {
    api.PUT.mockResolvedValue(ok(supplier));
    const form = await dialog(<CostRatioDialog supplier={supplier} before="0.8" onClose={vi.fn()} />);
    await typeInto(field(form, "ratio"), ratio);
    expect(form.querySelector("del")?.textContent).toBe("0.8");
    expect(form.querySelector("ins")?.textContent).toBe(ratio);
    await submit(form);
    expect(api.PUT).not.toHaveBeenCalled();
    await typeInto(reason(form), "Contract discount");
    await submit(form);
    expect(api.PUT).toHaveBeenCalledExactlyOnceWith("/api/admin/v1/suppliers/{supplier_id}/cost-ratio", {
      params: { path: { supplier_id: supplier.id }, header: { "Idempotency-Key": expect.any(String) } },
      body: { ratio, reason: "Contract discount" },
    });
  },
);

it.each(["", "0", "-1", "10.000001", "1.1234567", "1e-1"])("rejects ratio %j before the write", async (ratio) => {
  const form = await dialog(<CostRatioDialog supplier={supplier} before="0.8" onClose={vi.fn()} />);
  await typeInto(reason(form), "Contract discount");
  await typeInto(field(form, "ratio"), ratio);
  await submit(form);
  expect(form.querySelector("[role=alert]")?.textContent).toContain("at most six decimal places");
  expect(api.PUT).not.toHaveBeenCalled();
});

it.each([
  [{ last4: "abcd", group_id: group.id }, "Standard"],
  [{ last4: "abcd", group_id: other.id }, "Premium"],
  [{ last4: "abcd" }, "did not list this key"],
])("shows the relay lookup result before adding a pasted key", async (result, expected) => {
  api.POST.mockResolvedValue(ok(result));
  const form = await dialog(<AddKeysDialog supplier={relay} groups={[group, other]} onClose={vi.fn()} />);
  await typeInto(field(form, "keys"), "  mock-key-abcd  ");
  await act(async () => button(form, "Identify key").click());
  expect(api.POST).toHaveBeenCalledExactlyOnceWith("/api/admin/v1/suppliers/{supplier_id}/key-identifications", {
    params: { path: { supplier_id: relay.id } },
    body: { key: "mock-key-abcd" },
    signal: expect.any(AbortSignal),
  });
  expect(form.querySelector("[role=status]")?.textContent).toContain(expected);
  expect(form.querySelector("[role=status]")?.textContent).not.toContain("mock-key-abcd");
});

it("ignores a lookup that finishes after the key changes", async () => {
  const reply = deferred<ReturnType<typeof ok>>();
  api.POST.mockReturnValue(reply.promise);
  const form = await dialog(<AddKeysDialog supplier={relay} groups={[group, other]} onClose={vi.fn()} />);
  await typeInto(field(form, "keys"), "mock-key-abcd");
  await act(async () => button(form, "Identify key").click());
  expect(form.querySelector("[role=status]")?.textContent).toContain("Identifying");
  await typeInto(field(form, "keys"), "another-key");
  await act(async () => reply.resolve(ok({ last4: "abcd", group_id: group.id })));
  expect(form.querySelector("[role=status]")).toBeNull();
  expect(api.POST.mock.calls[0]?.[1].signal.aborted).toBe(true);
});

it("offers a retry when looking up a pasted key is refused", async () => {
  api.POST.mockResolvedValueOnce({ response: new Response(null, { status: 429 }) });
  api.POST.mockResolvedValueOnce(ok({ last4: "abcd", group_id: group.id }));
  const form = await dialog(<AddKeysDialog supplier={relay} groups={[group]} onClose={vi.fn()} />);
  await typeInto(field(form, "keys"), "mock-key-abcd");
  await act(async () => button(form, "Identify key").click());
  expect(form.querySelector("[role=alert]")?.textContent).toContain("failed");
  await act(async () => button(form, "Identify key").click());
  expect(form.querySelector("[role=status]")?.textContent).toContain("Standard");
});

it("still adds a batch of relay keys to the selected group", async () => {
  api.POST.mockResolvedValue(ok({ data: [] }));
  const form = await dialog(<AddKeysDialog supplier={relay} groups={[group, other]} onClose={vi.fn()} />);
  const select = form.querySelector<HTMLSelectElement>('select[name="group_id"]') as HTMLSelectElement;
  expect([...select.options].map((option) => option.value)).toEqual(["", group.id]);
  await act(async () => {
    select.value = group.id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await typeInto(field(form, "keys"), "mock-key-abcd\nmock-key-efgh");
  expect(form.textContent).toContain("Paste one key at a time to identify its group.");
  await typeInto(reason(form), "Add relay credentials");
  await submit(form);
  expect(api.POST).toHaveBeenCalledExactlyOnceWith("/api/admin/v1/suppliers/{supplier_id}/keys", {
    params: { path: { supplier_id: relay.id }, header: { "Idempotency-Key": expect.any(String) } },
    body: {
      keys: ["mock-key-abcd", "mock-key-efgh"],
      group_id: group.id,
      max_concurrency: 20,
      requests_per_minute: 300,
      reason: "Add relay credentials",
    },
  });
});

it("identifies a key pasted when connecting a relay group", async () => {
  api.POST.mockResolvedValue(ok({ last4: "abcd", group_id: other.id }));
  const form = await dialog(
    <ConnectGroupDialog supplier={relay} group={group} groups={[group, other]} onClose={vi.fn()} />,
  );
  await act(async () => form.querySelector<HTMLInputElement>('input[value="paste"]')?.click());
  await typeInto(field(form, "key"), "mock-key-abcd");
  await act(async () => button(form, "Identify key").click());
  expect(form.querySelector("[role=status]")?.textContent).toContain("Premium");
  expect(api.POST).toHaveBeenCalledTimes(1);
});
