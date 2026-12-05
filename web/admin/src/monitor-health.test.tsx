// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { afterEach, expect, it, vi } from "vitest";
import { HealthCard } from "./monitor-health";
import { renderInDom } from "./test-dom";

const api = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("./test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", async (original) =>
  (await import("./test-dom")).signedIn(original, ["suppliers.view", "sites.manage"]),
);
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/">{children}</a>,
}));

const monitor = {
  calls: 0,
  failures: 0,
  lines: [],
  buckets: [],
  window: "24h",
} as unknown as AdminSchemas["OperationsMonitor"];
const supplier = {
  id: "s1",
  name: "North",
  kind: "newapi",
  origin: "https://north.example",
  upstream_account: "ops",
  native_unit: "usd",
  settlement_currency: "USD",
  status: "active",
  balance_days: 3,
};
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const empty = ok({ data: [], next_cursor: null });

const detail = ok({ supplier, groups: [], credentials: [], unbound_keys: [], endpoints: [] });
const serve = (suppliers: unknown) =>
  api.GET.mockImplementation((path: string) =>
    path === "/api/admin/v1/suppliers" ? suppliers : path.endsWith("{supplier_id}") ? detail : empty,
  );

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
});
async function card() {
  const { container, unmount } = await renderInDom(<HealthCard monitor={monitor} />);
  mounted.push(unmount);
  return container;
}

// The score takes points off for a balance lasting under 5 days, so a supplier list not read says nothing of the score.
it("shows the score once every supplier is read", async () => {
  serve(Promise.resolve(ok({ data: [supplier], next_cursor: null })));
  const container = await card();
  await vi.waitFor(() => expect(container.textContent).toContain("94"));
});

it.each([
  ["is being read", new Promise(() => {})],
  ["failed", Promise.resolve({ response: new Response(null, { status: 500 }) })],
])("shows no score while the supplier list %s", async (_, suppliers) => {
  serve(suppliers);
  const container = await card();
  await vi.waitFor(() => expect(api.GET).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(container.textContent).not.toMatch(/100|94/);
  expect(container.querySelector("[role=img]")).toBeNull();
});

it("shows the read error, with its retry, after the supplier list failed", async () => {
  serve(Promise.resolve({ response: new Response(null, { status: 500 }) }));
  const container = await card();
  await vi.waitFor(() => expect(container.textContent).toContain("state.errorTitle"), { timeout: 15_000 });
  expect(container.textContent).not.toMatch(/100|94/);
}, 20_000);
