// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderInDom, typeInto } from "../test-dom";
import { Toasts } from "../toasts";
import AddUpstream from "./add-dialog";
import { RelayGroups } from "./relay-groups";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("../test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", async (original) =>
  (await import("../test-dom")).signedIn(original, ["suppliers.view", "suppliers.manage", "catalog.manage"]),
);
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/">{children}</a>,
}));

type SupplierType = AdminSchemas["SupplierType"];
const type = (kind: string, over: Partial<SupplierType>): SupplierType => ({
  kind,
  mode: "direct",
  name: kind,
  group: "official",
  entries: [],
  families: ["openai"],
  forms: [],
  fields: [{ name: "keys", kind: "keys", required: true }],
  lists_models: true,
  reads_balance: false,
  ...over,
});
const entry = { id: "e1", origin: "https://api.deepseek.com", currency: "CNY" } as SupplierType["entries"][number];
const types = [
  type("newapi", { mode: "relay", group: "relay", name: "New API", fields: [] }),
  type("compatible", { name: "OpenAI-compatible", group: "relay" }),
  type("deepseek", { name: "DeepSeek", group: "domestic", entries: [entry] }),
  type("bedrock", { name: "Bedrock", mode: "cloud", group: "cloud", entries: [entry] }),
];
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) });
const refusal = (status: number, code: string) => ({
  error: { error: { code, message: "no" } },
  response: new Response(null, { status }),
});

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.resetAllMocks();
});
async function wizard() {
  api.GET.mockImplementation((path: string) =>
    Promise.resolve(path.endsWith("/supplier-types") ? ok({ data: types }) : ok({ data: [], next_cursor: null })),
  );
  const { container, unmount } = await renderInDom(
    <>
      <AddUpstream onClose={vi.fn()} />
      <Toasts />
    </>,
  );
  mounted.push(unmount);
  return container;
}
const dialog = () => document.querySelector("dialog") as HTMLDialogElement;
const press = (text: string | RegExp) =>
  act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>("dialog button")]
      .find((b) => (typeof text === "string" ? b.textContent === text : text.test(b.textContent ?? "")))
      ?.click(),
  );
const field = (name: string) => dialog().querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name=${name}]`);
const labelled = (label: string) =>
  [...dialog().querySelectorAll("label")].find((l) => l.textContent === label)?.control as HTMLInputElement;

it("starts from the three kinds, and a cloud account picks its vendor from the registry's cloud types only", async () => {
  await wizard();
  await vi.waitFor(() => expect(dialog().textContent).toContain("Cloud vendor"));
  expect(dialog().textContent).toContain("Relay");
  expect(dialog().textContent).toContain("Custom API");
  await press(/^Cloud vendor/);
  await vi.waitFor(() => expect(dialog().textContent).toContain("Step 2 of 3"));
  const names = dialog().textContent ?? "";
  expect(names).toContain("DeepSeek");
  expect(names).toContain("Bedrock");
  expect(names).not.toContain("New API");
  expect(names).not.toContain("OpenAI-compatible");
  await press("Back");
  await vi.waitFor(() => expect(dialog().textContent).toContain("Step 1"));
});

it("fills a custom API's address and keys from a pasted curl command, and sends them", async () => {
  await wizard();
  await vi.waitFor(() => expect(dialog().textContent).toContain("Custom API"));
  await press(/^Custom API/);
  await vi.waitFor(() => expect(dialog().textContent).toContain("Step 2 of 2"));
  await typeInto(
    labelled("Paste connection info") as unknown as HTMLTextAreaElement,
    "curl https://relay.example.cn/v1/chat/completions -H 'Authorization: Bearer sk-live-abcdef123'",
  );
  await press("Recognise");
  await vi.waitFor(() => expect((field("origin") as HTMLInputElement).value).toBe("https://relay.example.cn"));
  expect((field("keys") as HTMLTextAreaElement).value).toBe("sk-live-abcdef123");
  await typeInto(field("name") as HTMLInputElement, "Relay by token");
  api.POST.mockResolvedValue(
    ok({ supplier: { id: "s9", name: "Relay by token" }, checks: [{ outcome: "passed", last4: "f123" }] }, 201),
  );
  const reason = [...dialog().querySelectorAll("textarea")].find(
    (one) => !one.name && one !== (labelled("Paste connection info") as unknown),
  );
  await typeInto(reason as HTMLTextAreaElement, "New source");
  await act(async () => dialog().querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(api.POST).toHaveBeenCalled());
  const [path, init] = api.POST.mock.calls[0] ?? [];
  expect(path).toBe("/api/admin/v1/supplier-types/{kind}/suppliers");
  expect(init.body).toMatchObject({ origin: "https://relay.example.cn", keys: ["sk-live-abcdef123"] });
  await vi.waitFor(() => expect(dialog().textContent).toContain("its quality check is running"));
  // the key is in the request and nowhere on the page after it
  expect(document.body.textContent).not.toContain("sk-live-abcdef123");
});

it("says plainly that a recognised One API cannot be connected", async () => {
  await wizard();
  await vi.waitFor(() => expect(dialog().textContent).toContain("Relay"));
  await press(/^Relay/);
  api.POST.mockResolvedValue(refusal(422, "unprocessable"));
  await typeInto(field("origin") as HTMLInputElement, "https://old.example.com");
  await act(async () => dialog().querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(dialog().textContent).toContain("cannot be connected yet (One API, for one)"));
});

it("asks only for the parts of the login way chosen", async () => {
  await wizard();
  await vi.waitFor(() => expect(dialog().textContent).toContain("Relay"));
  await press(/^Relay/);
  api.POST.mockResolvedValueOnce(
    ok({ origin: "https://api.example.cn", kind: "newapi", login_fields: ["access_token", "email", "password"] }),
  );
  await typeInto(field("origin") as HTMLInputElement, "https://api.example.cn");
  await act(async () => dialog().querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(field("login_access_token")).not.toBeNull());
  expect(field("login_password")).toBeNull();
  const password = [...dialog().querySelectorAll<HTMLInputElement>("input[type=radio]")].find((one) =>
    one.labels?.[0]?.textContent?.startsWith("The account's password"),
  );
  await act(async () => password?.click());
  await vi.waitFor(() => expect(field("login_password")).not.toBeNull());
  expect(field("login_access_token")).toBeNull();
});

const group = (id: string, name: string) => ({
  id,
  upstream_ref: id,
  name,
  ratio: "1.5",
  selected: false,
  present: true,
  key_state: "pending" as const,
  model_count: 12,
});

it("takes in the groups ticked, each with a token the system makes, or names the ones a paste left out", async () => {
  const supplier = {
    id: "s1",
    name: "North",
    kind: "newapi",
    mode: "relay",
    origin: "https://north.example",
    upstream_account: "ops",
    native_unit: "usd",
    settlement_currency: "USD",
    status: "active",
  };
  api.GET.mockResolvedValue(
    ok({
      supplier,
      groups: [group("g1", "default"), group("g2", "vip"), group("g3", "free")],
      credentials: [],
      unbound_keys: [],
    }),
  );
  api.POST.mockResolvedValue(ok({ group: group("g1", "default") }, 202));
  const { unmount } = await renderInDom(<RelayGroups supplierId="s1" step={null} onClose={vi.fn()} />);
  mounted.push(unmount);
  await vi.waitFor(() => expect(dialog()?.textContent).toContain("vip"));
  await act(async () => labelled("default").click());
  await act(async () => labelled("vip").click());
  expect(dialog().querySelector("button[type=submit]")?.textContent).toBe("Take in 2 groups");
  const reason = () =>
    [...dialog().querySelectorAll("textarea")].find((one) => !one.labels?.[0]?.textContent?.includes("token"));

  const paste = [...dialog().querySelectorAll<HTMLInputElement>("input[type=radio]")].find(
    (one) => one.value === "paste",
  );
  await act(async () => paste?.click());
  await typeInto(labelled("Each group's token") as unknown as HTMLTextAreaElement, "default sk-only-one");
  await typeInto(reason() as HTMLTextAreaElement, "Take the site in");
  await act(async () => dialog().querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(dialog().textContent).toContain("No token pasted for: vip"));
  expect(api.POST).not.toHaveBeenCalled();

  const make = [...dialog().querySelectorAll<HTMLInputElement>("input[type=radio]")].find(
    (one) => one.value === "make",
  );
  await act(async () => make?.click());
  await act(async () => dialog().querySelector<HTMLButtonElement>("button[type=submit]")?.click());
  await vi.waitFor(() => expect(api.POST).toHaveBeenCalledTimes(2));
  expect(api.POST.mock.calls.map(([, init]) => [init.params.path.group_id, init.body.key_source])).toEqual([
    ["g1", "make"],
    ["g2", "make"],
  ]);
  await vi.waitFor(() => expect(dialog().textContent).toContain("2 groups taken in"));
});
