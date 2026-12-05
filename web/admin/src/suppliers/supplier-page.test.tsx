// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { tabsOf } from "../pages/supplier";
import type { SupplierView } from "../queries";
import { renderInDom, typeInto } from "../test-dom";
import { Toasts } from "../toasts";
import GroupsTab from "./groups-tab";
import { ModelNames } from "./model-names";
import { SupplierFigures } from "./supplier-figures";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("../test-dom")).withAdminApi(original, api));
const permissions = vi.hoisted(() => ["suppliers.view", "suppliers.manage", "sites.manage"]);
vi.mock("@axiom/app", async (original) => (await import("../test-dom")).signedIn(original, permissions));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/">{children}</a>,
}));

type Group = AdminSchemas["SupplierGroup"];
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) });
const never = () => new Promise(() => {});
const supplier: AdminSchemas["Supplier"] = {
  id: "s1",
  name: "North",
  kind: "newapi",
  mode: "relay",
  origin: "https://north.example",
  upstream_account: "ops",
  native_unit: "usd",
  settlement_currency: "USD",
  status: "active",
  unit_value: "7",
};
const group = (id: string, over: Partial<Group> = {}): Group => ({
  id,
  upstream_ref: id,
  name: id,
  ratio: "1",
  selected: false,
  present: true,
  ...over,
});
const inUse = group("vip", { selected: true, key_state: "ready" });
const fresh = group("free", { key_state: "pending" });
const detail = (over: Partial<SupplierView> = {}): SupplierView => ({
  supplier,
  groups: [inUse, fresh],
  credentials: [{ id: "c1", group_id: "vip", upstream_key_ref: "k", status: "active", max_concurrency: 1 }],
  unbound_keys: [],
  endpoints: [],
  ...over,
});
// An account with every step done, so it shows its figures.
const ready = () => detail({ groups: [inUse, group("free", { key_state: "unavailable" })] });
const monitor = (lines: AdminSchemas["MonitorLine"][], calls: number) =>
  ok({ calls, failures: 0, lines, buckets: [], window: "24h" });

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
  permissions.splice(0, permissions.length, "suppliers.view", "suppliers.manage", "sites.manage");
});
async function render(node: React.ReactNode) {
  const { container, unmount } = await renderInDom(
    <>
      {node}
      <Toasts />
    </>,
  );
  mounted.push(unmount);
  return container;
}
const answer = (route: (path: string, init?: { params?: { query?: Record<string, string> } }) => unknown) =>
  api.GET.mockImplementation((path: string, init) =>
    Promise.resolve(route(path, init) ?? ok({ data: [], next_cursor: null })),
  );

it.each([
  [
    true,
    [
      "upstream.detail.tabs.groups",
      "upstream.detail.tabs.models",
      "upstream.detail.tabs.tokens",
      "upstream.detail.tabs.sync",
      "upstream.detail.tabs.settings",
    ],
  ],
  [
    false,
    [
      "upstream.detail.tabs.overview",
      "upstream.detail.tabs.models",
      "upstream.detail.tabs.keys",
      "upstream.detail.tabs.settings",
    ],
  ],
])("a relay (%s) has its own tabs", (relay, labels) => {
  expect(tabsOf(relay).map((tab) => tab.label)).toEqual(labels);
});

it.each([
  ["while the monitor answers", () => never(), false],
  [
    "with the traffic",
    () => Promise.resolve(monitor([{ supplier_id: "s1", group_id: "vip", calls: 30, failures: 0 }], 100)),
    true,
  ],
])("shows the figures only once their data is in: %s", async (_, reply, shown) => {
  api.GET.mockImplementation(() => reply());
  const container = await render(<SupplierFigures detail={ready()} />);
  await act(async () => {});
  if (shown) {
    await vi.waitFor(() => expect(container.textContent).toContain("Share of traffic30%"));
    expect(container.textContent).toContain("Groups1/ 2");
    expect(container.textContent).toContain("Balance—");
  } else expect(container.textContent).not.toMatch(/%|Groups/);
});

it("says an account without calls has none rather than 0% success", async () => {
  api.GET.mockImplementation(() => Promise.resolve(monitor([], 10)));
  const container = await render(<SupplierFigures detail={ready()} />);
  await vi.waitFor(() => expect(container.textContent).toContain("Success, last 24 hours—No traffic"));
});

it("shows no figures while the account is being connected", async () => {
  permissions.splice(0, permissions.length, "suppliers.view");
  const connecting = await render(
    <SupplierFigures detail={{ ...ready(), supplier: { ...supplier, unit_value: undefined } }} />,
  );
  await act(async () => {});
  expect(connecting.textContent).toBe("");
});

it("leaves the traffic figures out for a session that may not read the monitor", async () => {
  permissions.splice(0, permissions.length, "suppliers.view");
  const container = await render(<SupplierFigures detail={ready()} />);
  await vi.waitFor(() => expect(container.textContent).toContain("Groups"));
  expect(container.textContent).not.toContain("Success");
});

const tick = (container: HTMLElement, name: string) =>
  act(async () =>
    [...container.querySelectorAll("tbody tr")]
      .find((row) => row.textContent?.includes(name))
      ?.querySelector<HTMLButtonElement>("[role=checkbox]")
      ?.click(),
  );
const press = (root: ParentNode, text: string) =>
  act(async () => [...root.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text)?.click());
const submit = async (reason: string) => {
  const form = document.querySelector("dialog") as HTMLDialogElement;
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, reason);
  await act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
};

it.each([
  ["Take in", "POST", [["free", { key_source: "make" }]]],
  ["Stop", "PUT", [["vip", { selected: false }]]],
] as const)("%s acts only on the picked groups it applies to", async (button, method, want) => {
  answer(() => undefined);
  api.POST.mockResolvedValue(ok({ group: fresh }, 202));
  api.PUT.mockResolvedValue(ok(inUse));
  const container = await render(<GroupsTab detail={detail()} />);
  await tick(container, "vip");
  await tick(container, "free");
  await press(container, button);
  await submit("Rotation");
  const calls = api[method].mock.calls;
  await vi.waitFor(() => expect(calls.length).toBe(1));
  expect(calls.map(([, init]) => [init.params.path.group_id, { ...init.body, reason: undefined }])).toEqual(
    want.map(([id, body]) => [id, { ...body, reason: undefined }]),
  );
});

it("tells a refusal and drops the done from the pick when the send again is a replay", async () => {
  answer(() => undefined);
  const again = group("again", { key_state: "pending" });
  const replay = {
    data: { group: fresh },
    response: new Response(null, { status: 202, headers: { "Idempotency-Replayed": "true" } }),
  };
  api.POST.mockImplementation((_, init) =>
    Promise.resolve(
      init.params.path.group_id === "again"
        ? { error: { error: { code: "conflict", message: "no" } }, response: new Response(null, { status: 409 }) }
        : replay,
    ),
  );
  const container = await render(<GroupsTab detail={detail({ groups: [inUse, fresh, again] })} />);
  await tick(container, "free");
  await tick(container, "again");
  await press(container, "Take in");
  await submit("Rotation");
  await vi.waitFor(() => expect(document.body.textContent).toContain("again (failed)"));
  const picked = [...container.querySelectorAll("tbody tr")].filter(
    (row) => row.querySelector("[role=checkbox]")?.getAttribute("aria-checked") === "true",
  );
  expect(picked.map((row) => row.textContent?.includes("again"))).toEqual([true]);
});

const name = (pile: AdminSchemas["SupplierModelPile"], upstream: string, over: object = {}) => ({
  group_id: "vip",
  upstream_name: upstream,
  formats: ["chat"],
  pile,
  first_seen_at: "2026-12-01T00:00:00Z",
  ...over,
});
const endpoint = (id: string, enabled: boolean): AdminSchemas["SupplierEndpoint"] => ({
  id,
  group_id: "vip",
  model_id: "m",
  upstream_name: id,
  formats: ["chat"],
  cost_state: "known",
  enabled,
});
const piles: Record<string, object[]> = {
  review: [name("review", "mystery")],
  listed: [
    name("listed", "routed", { endpoint_id: "routed", model_id: "m1" }),
    name("listed", "idle", { endpoint_id: "idle", model_id: "m2" }),
  ],
  known: [name("known", "draft", { model_id: "m3" })],
  outdated: [name("outdated", "old-0301")],
};
const names = (failing?: string, more?: string) =>
  answer((path, init) => {
    if (!path.endsWith("/models")) return undefined;
    const pile = init?.params?.query?.pile ?? "";
    if (pile === failing) return { response: new Response(null, { status: 422 }) };
    if (pile === more) return init?.params?.query?.cursor ? never() : ok({ data: piles[pile], next_cursor: "next" });
    return ok({ data: piles[pile] ?? [], next_cursor: null });
  });
const withEndpoints = detail({ endpoints: [endpoint("routed", true), endpoint("idle", false)] });

it("puts every name in one of its five states", async () => {
  names();
  const container = await render(<ModelNames detail={withEndpoints} rights={{ suppliers: true, catalog: true }} />);
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  const state = (upstream: string) =>
    [...container.querySelectorAll("tbody tr")].find((row) => row.textContent?.includes(upstream))?.textContent;
  expect(state("routed")).toContain("In routing");
  expect(state("idle")).toContain("On sale, not in routing");
  expect(state("draft")).toContain("Not on sale");
  expect(state("mystery")).toContain("Not matched");
  expect(state("old-0301")).toContain("Old version");
  expect(container.textContent).toContain("5 of 5 listed");
});

it("shows a pile's failure, with no count or empty message", async () => {
  names("known");
  const container = await render(<ModelNames detail={withEndpoints} rights={{ suppliers: true, catalog: true }} />);
  await vi.waitFor(() => expect(container.textContent).toContain("state.errorTitle"), { timeout: 15_000 });
  expect(container.textContent).not.toMatch(/listed|lists no models/);
}, 20_000);

it("gives no count while a pile has pages to come", async () => {
  names(undefined, "listed");
  const container = await render(<ModelNames detail={withEndpoints} rights={{ suppliers: true, catalog: true }} />);
  await vi.waitFor(() => expect(api.GET.mock.calls.some(([, init]) => init?.params?.query?.cursor)).toBe(true));
  await act(async () => {});
  expect(container.textContent).not.toMatch(/listed|lists no models/);
});

it("adds to routing only the picked names on sale and out of it", async () => {
  names();
  api.PUT.mockResolvedValue(ok(endpoint("idle", true)));
  const container = await render(<ModelNames detail={withEndpoints} rights={{ suppliers: true, catalog: true }} />);
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  await tick(container, "routed");
  await tick(container, "idle");
  await tick(container, "draft");
  // The bar's button, not the row's own.
  await press(container.querySelector('[aria-label="selection.region"]') as HTMLElement, "Add to routing");
  // A relay names each with its group, as two groups may list one name.
  expect(document.querySelector("dialog")?.textContent).toContain("idle · vip");
  await submit("Launch");
  await vi.waitFor(() => expect(document.body.textContent).toContain("models added to routing"));
  expect(api.PUT.mock.calls.map(([, init]) => [init.params.path.endpoint_id, init.body.enabled])).toEqual([
    ["idle", true],
  ]);
});

it("keeps an endpoint whose name the upstream withdrew, with its switch", async () => {
  names();
  const gone = endpoint("retired", true);
  const container = await render(
    <ModelNames
      detail={detail({ endpoints: [endpoint("routed", true), endpoint("idle", false), gone] })}
      rights={{ suppliers: true, catalog: true }}
    />,
  );
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  const row = [...container.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("retired"));
  expect(row?.textContent).toContain("Withdrawn upstream");
  expect(row?.textContent).toContain("Disable");
  expect(container.textContent).toContain("6 of 6 listed");
});

it.each([
  [{ suppliers: true, catalog: false }, ["Add to routing"], ["Put on sale"]],
  [{ suppliers: false, catalog: true }, ["Put on sale"], ["Add to routing", "Match to a model"]],
])("offers only the actions the session may take: %j", async (rights, offered, withheld) => {
  names();
  const container = await render(<ModelNames detail={withEndpoints} rights={rights} />);
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  await tick(container, "draft");
  const buttons = [...container.querySelectorAll("button")].map((b) => b.textContent);
  for (const words of offered) expect(buttons).toContain(words);
  for (const words of withheld) expect(buttons).not.toContain(words);
});

it("puts at most 200 models on sale at once", async () => {
  answer((path, init) =>
    path.endsWith("/models")
      ? ok({
          data:
            init?.params?.query?.pile === "known"
              ? Array.from({ length: 201 }, (_, n) => name("known", `draft-${n}`, { model_id: `m${n}` }))
              : [],
          next_cursor: null,
        })
      : undefined,
  );
  const container = await render(<ModelNames detail={withEndpoints} rights={{ suppliers: true, catalog: true }} />);
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  await act(async () => container.querySelector<HTMLButtonElement>("thead [role=checkbox]")?.click());
  await press(container.querySelector('[aria-label="selection.region"]') as HTMLElement, "Put on sale");
  expect(document.querySelector("dialog")).toBeNull();
  await vi.waitFor(() => expect(document.body.textContent).toContain("At most 200 models"));
});

it("gives no share when the window had no requests at all", async () => {
  api.GET.mockImplementation(() => Promise.resolve(monitor([], 0)));
  const container = await render(<SupplierFigures detail={ready()} />);
  await vi.waitFor(() => expect(container.textContent).toContain("Share of traffic—"));
});
