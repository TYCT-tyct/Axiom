// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { renderInDom, signedIn, typeInto } from "../test-dom";
import KeysTab from "./keys-tab";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("../test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", (original) => signedIn(original, ["suppliers.view"]));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
}));

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const key = (n: number) => ({
  id: `k${n}`,
  group_id: "g",
  upstream_key_ref: `ref${n}`,
  status: "active",
  max_concurrency: 1,
});

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
});

it("gives no total and no figures when a later page fails, but the list's error", async () => {
  api.GET.mockImplementation((path: string, init?: { params?: { query?: { cursor?: string } } }) => {
    if (path !== "/api/admin/v1/supplier-credentials") return Promise.resolve(ok({ data: [], next_cursor: null }));
    return Promise.resolve(
      init?.params?.query?.cursor
        ? { response: new Response(null, { status: 422 }) }
        : ok({ data: Array.from({ length: 100 }, (_, n) => key(n)), next_cursor: "next" }),
    );
  });
  const { container, unmount } = await renderInDom(<KeysTab credential={undefined} />);
  mounted.push(unmount);
  await vi.waitFor(() => expect(container.textContent).toContain("state.errorTitle"), { timeout: 15_000 });
  expect(container.textContent).not.toContain("Keys100");
  // A search would say how many of the list it leaves, which is not known.
  await typeInto(container.querySelector("input") as HTMLInputElement, "ref1");
  await vi.waitFor(() => expect(container.querySelector("input")?.value).toBe("ref1"));
  expect(container.textContent).not.toContain("/ 100");
}, 20_000);

it("counts every key across the list's pages, not the first page's", async () => {
  api.GET.mockImplementation((path: string, init?: { params?: { query?: { cursor?: string } } }) => {
    if (path !== "/api/admin/v1/supplier-credentials") return Promise.resolve(ok({ data: [], next_cursor: null }));
    return Promise.resolve(
      init?.params?.query?.cursor
        ? ok({ data: [key(100)], next_cursor: null })
        : ok({ data: Array.from({ length: 100 }, (_, n) => key(n)), next_cursor: "next" }),
    );
  });
  const { container, unmount } = await renderInDom(<KeysTab credential={undefined} />);
  mounted.push(unmount);
  await vi.waitFor(() => expect(container.querySelector("table")).not.toBeNull());
  // The strip's first figure: its label, then the count.
  expect(container.textContent).toContain("Keys101");
}, 15_000);
