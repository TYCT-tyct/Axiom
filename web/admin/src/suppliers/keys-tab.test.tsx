// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderInDom, signedIn, typeInto } from "../test-dom";
import { RemoveCredentialDialog } from "./credential-dialogs";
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

// The platform asks for no typed names here (session.confirm_by_name absent), yet a key's last four are still typed:
// they are the action's own confirmation, not a name the switch can turn off.
it("deletes one key only once its last four characters are typed", async () => {
  const credential = { ...key(1), supplier_id: "s1", last4: "1234" } as Parameters<
    typeof RemoveCredentialDialog
  >[0]["credential"];
  const { unmount } = await renderInDom(
    <RemoveCredentialDialog credential={credential} line="Standard" mates={0} onClose={() => {}} />,
  );
  mounted.push(unmount);
  const form = document.querySelector("dialog") as HTMLDialogElement;
  const submit = () => act(async () => form.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  const last4 = form.querySelector("input[name=confirm]") as HTMLInputElement;
  await typeInto(form.querySelector("textarea") as HTMLTextAreaElement, "Revoked upstream");
  await submit();
  await typeInto(last4, "9999");
  await submit();
  expect(api.POST).not.toHaveBeenCalled();
  api.POST.mockResolvedValue(ok({ ...credential, status: "erased" }));
  await typeInto(last4, "1234");
  await submit();
  await vi.waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
});
