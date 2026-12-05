// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { useAllSuppliers } from "./all-suppliers";
import { renderInDom } from "./test-dom";

const api = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("./test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", async (original) => (await import("./test-dom")).signedIn(original, ["suppliers.view"]));

const supplier = (id: string) => ({ id, name: id });
const page = (data: unknown[], next_cursor: string | null) => ({
  data: { data, next_cursor },
  response: new Response(null, { status: 200 }),
});
const failed = { response: new Response(null, { status: 500 }) };

function Reader() {
  const { suppliers, ready } = useAllSuppliers();
  return <p>{`${ready ? "ready" : "reading"}:${suppliers.length}`}</p>;
}

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
});

// ready is the one flag a page trusts to say "these are all the suppliers", so an empty list that is only a failed read
// must not make it true. A failed read is asked again by the query (3 more times) before it is told as failed.
it.each([
  ["the first page failed", [failed], 4, "reading:0"],
  ["every page is in", [page([supplier("a")], "n"), page([supplier("b")], null)], 2, "ready:2"],
  ["the first page is in and the next failed", [page([supplier("a")], "n"), failed], 5, "reading:1"],
  ["there are none", [page([], null)], 1, "ready:0"],
])(
  "is ready only when %s",
  async (_, replies, calls, want) => {
    for (const reply of replies) api.GET.mockResolvedValueOnce(reply);
    api.GET.mockResolvedValue(failed);
    const { container, unmount } = await renderInDom(<Reader />);
    mounted.push(unmount);
    await vi.waitFor(() => expect(api.GET).toHaveBeenCalledTimes(calls), { timeout: 15_000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(api.GET).toHaveBeenCalledTimes(calls);
    expect(container.textContent).toBe(want);
  },
  20_000,
);
