// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { AccountName } from "./account-name";
import { renderInDom } from "./test-dom";

const api = vi.hoisted(() => ({ GET: vi.fn() }));
const session = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock("@axiom/api", async (original) => (await import("./test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", async (original) => ({
  ...(await original<typeof import("@axiom/app")>()),
  useSession: () => ({ user: { id: "u1" }, account: "a1", permissions: session.permissions }),
}));

const id = "acct_01jabcdefghjkmnpqrstvwxyz";
const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
});

// A list's account is its name with the ID in the title, for a session that may read accounts; for one that may not, or
// where the read fails, it is what an ID looks like in a list, and no request is made for a session that may not.
it("writes an account by its name, the ID in the title, and by its short ID where the name cannot be read", async () => {
  session.permissions = ["users.view"];
  api.GET.mockResolvedValueOnce({ data: { id, name: "Northwind" }, response: new Response() });
  const named = await renderInDom(<AccountName id={id} />);
  mounted.push(named.unmount);
  await vi.waitFor(() => expect(named.container.textContent).toBe("Northwind"));
  expect(named.container.querySelector("[title]")?.getAttribute("title")).toBe(id);

  session.permissions = [];
  api.GET.mockClear();
  const unnamed = await renderInDom(<AccountName id={id} />);
  mounted.push(unnamed.unmount);
  expect(unnamed.container.textContent).toBe(id.slice(-8));
  expect(api.GET).not.toHaveBeenCalled();
});
