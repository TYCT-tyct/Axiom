// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Waiting } from "./approval-queue";
import { renderInDom } from "./test-dom";

type Approval = AdminSchemas["OperationsApproval"];

const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  list: { data: [] as unknown[], next: undefined as string | undefined, fail: false, hang: false },
}));

vi.mock("@axiom/api", async (original) => (await import("./test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", async (original) => ({
  ...(await original<typeof import("@axiom/app")>()),
  useSession: () => ({ user: { id: "operator" }, account: "site", reason_required: false }),
  useErrors: () => ({ message: () => "The change was refused", field: () => undefined }),
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: React.ReactNode }) => <a href="#top">{children}</a>,
}));

const wide = vi.hoisted(() => ({ matches: true }));

beforeEach(() => {
  window.matchMedia = (() => ({
    matches: wide.matches,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  api.list.data = [];
  api.list.next = undefined;
  api.list.fail = false;
  api.list.hang = false;
  api.GET.mockImplementation(() => {
    if (api.list.hang) return new Promise(() => {});
    return Promise.resolve(
      api.list.fail
        ? { error: { error: { code: "internal", message: "x" } }, response: new Response(null, { status: 500 }) }
        : { data: { data: api.list.data, next_cursor: api.list.next }, response: new Response() },
    );
  });
  api.POST.mockReset();
  wide.matches = true;
});

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const unmount of mounted.splice(0)) await unmount();
});

const approval = (id: string, over: Partial<Approval> = {}): Approval => ({
  id,
  state: "pending",
  tier: "human",
  requested_at: "2026-12-04T08:00:00Z",
  expires_at: "2099-12-04T08:30:00Z",
  operation_id: `op-${id}`,
  credential_id: "cred",
  tool: "credit_grant",
  target: { kind: "account", id: `acct-${id}` },
  risk: "gift",
  params: {},
  summary: { account: `Account ${id}` },
  agent_reason: `reason of ${id}`,
  operation_state: "pending_approval",
  decidable: true,
  reasons: [{ code: "always" }],
  ...over,
});

// settle lets a read come back and reach the page: react-query hands its results on through a timer.
async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((done) => setTimeout(done, 5)));
}

async function open() {
  const view = await renderInDom(<Waiting />);
  mounted.push(view.unmount);
  await settle();
  return view.container;
}

const ticks = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>("[role=checkbox]")];
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll("button")].find((one) => one.textContent === name) as HTMLButtonElement;
const press = (target: HTMLElement) => act(async () => target.click());

const emptyText = "No proposals are waiting";

it("says nothing waits only once the list was read and is empty", async () => {
  expect((await open()).textContent).toContain(emptyText);
});

it.each([
  [
    "still loading",
    () => {
      api.list.hang = true;
    },
  ],
  [
    "failed",
    () => {
      api.list.fail = true;
    },
  ],
])("does not say nothing waits while the list is %s", async (_, arrange) => {
  vi.useFakeTimers();
  arrange();
  const view = await renderInDom(<Waiting />);
  mounted.push(view.unmount);
  // Past the retries a failed read goes through before the page gives up.
  for (let i = 0; i < 20; i++) await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(view.container.textContent).not.toContain(emptyText);
});

it("with more pages to read and none waiting on this one, offers the rest instead of saying none wait", async () => {
  api.list.data = [approval("lapsed", { decidable: false })];
  api.list.next = "cursor";
  const text = (await open()).textContent;
  expect(text).not.toContain(emptyText);
  expect(text).toContain("loadMore");
});

it("ticks only the low-risk proposals of a kind that has at least two, and not the medium or high ones", async () => {
  api.list.data = [
    approval("g1"),
    approval("g2"),
    approval("g3", { reasons: [{ code: "always" }, { code: "cap_single" }] }),
    approval("r1", { risk: "refund", tool: "refund_order" }),
    approval("p1", { risk: "price", tool: "price_publish" }),
    approval("solo", { risk: "routine", tool: "model_set_status" }),
  ];
  const root = await open();
  // A card for each proposal, the two of the one kind first and ticked, the others with no tick.
  const cards = [...root.querySelectorAll("ul[role=list] > li")];
  expect(cards).toHaveLength(6);
  expect(ticks(root)).toHaveLength(2);
  expect(cards.map((card) => card.querySelectorAll("[role=checkbox]").length)).toEqual([1, 1, 0, 0, 0, 0]);
});

it("approves the ticked proposals one by one, each with its own key, and names the one the server refused", async () => {
  api.list.data = [
    approval("g1"),
    approval("g2"),
    approval("g3"),
    approval("p1", { risk: "price", tool: "price_publish" }),
  ];
  api.POST.mockImplementation((_: string, { params }: { params: { path: { approval_id: string } } }) =>
    Promise.resolve(
      params.path.approval_id === "g2"
        ? { error: { error: { code: "conflict", message: "x" } }, response: new Response(null, { status: 409 }) }
        : {
            data: approval(params.path.approval_id, { state: "approved", operation_state: "succeeded" }),
            response: new Response(),
          },
    ),
  );
  const root = await open();
  const [one, two] = ticks(root);
  await press(one as HTMLElement);
  await press(two as HTMLElement);
  await press(button(document.body, "Approve together"));
  const dialog = document.querySelector("dialog[open]") as HTMLDialogElement;
  expect(dialog.textContent).toContain("Account g1");
  expect(dialog.textContent).toContain("Account g2");
  expect(dialog.textContent).not.toContain("Account g3");
  await press(dialog.querySelector("button[type=submit]") as HTMLElement);
  await settle();
  const sent = api.POST.mock.calls.map(([path, init]) => [
    path,
    init.params.path.approval_id,
    init.params.header["Idempotency-Key"],
  ]);
  expect(sent.map(([path, id]) => `${path} ${id}`)).toEqual([
    "/api/admin/v1/operations/approvals/{approval_id}/approve g1",
    "/api/admin/v1/operations/approvals/{approval_id}/approve g2",
  ]);
  expect(new Set(sent.map(([, , key]) => key)).size).toBe(2);
  const result = document.querySelector("dialog[open]")?.textContent ?? "";
  expect(result).toContain("1 proposal approved");
  expect(result).toContain("Account g1 (ID g1): The credit was given as the agent");
  expect(result).toContain("Account g2 (ID g2): This approval was decided, withdrawn or expired already");
});

it("counts what was approved from the answers, and tells two grants of one amount to one account apart by their IDs", async () => {
  const same = { summary: { account: "Northwind" } };
  api.list.data = [approval("aaaa1111", same), approval("bbbb2222", same)];
  api.POST.mockImplementation((_: string, { params }: { params: { path: { approval_id: string } } }) =>
    Promise.resolve({
      // The credential that asked is gone: the answer is a 200, and the grant was canceled, not approved.
      data: approval(params.path.approval_id, {
        state: params.path.approval_id === "aaaa1111" ? "canceled" : "approved",
        operation_state: params.path.approval_id === "aaaa1111" ? "canceled" : "succeeded",
      }),
      response: new Response(),
    }),
  );
  const root = await open();
  for (const box of ticks(root)) await press(box);
  await press(button(document.body, "Approve together"));
  const dialog = document.querySelector("dialog[open]") as HTMLDialogElement;
  expect(dialog.textContent).toContain("(ID aaaa1111)");
  expect(dialog.textContent).toContain("(ID bbbb2222)");
  await press(dialog.querySelector("button[type=submit]") as HTMLElement);
  await settle();
  const result = document.querySelector("dialog[open]")?.textContent ?? "";
  expect(result).toContain("1 proposal approved");
  expect(result).not.toContain("2 proposals approved");
  expect(result).toContain("(ID aaaa1111): The operations credential that asked");
  expect(result).toContain("(ID bbbb2222): The credit was given");
});

it("tells a run that a lost session stopped: what was done, who was refused, what was not sent, and sends only the rest again", async () => {
  api.list.data = [approval("g1"), approval("g2"), approval("g3")];
  let denied = true;
  api.POST.mockImplementation((_: string, { params }: { params: { path: { approval_id: string } } }) =>
    Promise.resolve(
      params.path.approval_id === "g2" && denied
        ? { error: { error: { code: "forbidden", message: "x" } }, response: new Response(null, { status: 403 }) }
        : {
            data: approval(params.path.approval_id, { state: "approved", operation_state: "succeeded" }),
            response: new Response(),
          },
    ),
  );
  const root = await open();
  for (const box of ticks(root)) await press(box);
  await press(button(document.body, "Approve together"));
  const dialog = document.querySelector("dialog[open]") as HTMLDialogElement;
  await press(dialog.querySelector("button[type=submit]") as HTMLElement);
  await settle();
  const said = document.querySelector("dialog[open]")?.textContent ?? "";
  expect(said).toContain("Done: Account g1");
  expect(said).toContain("Account g2");
  expect(said).toContain("Not sent: Account g3");
  const first = api.POST.mock.calls.map(([, init]) => [
    init.params.path.approval_id,
    init.params.header["Idempotency-Key"],
  ]);
  denied = false;
  await press(document.querySelector("dialog[open] button[type=submit]") as HTMLElement);
  await settle();
  const again = api.POST.mock.calls
    .slice(first.length)
    .map(([, init]) => [init.params.path.approval_id, init.params.header["Idempotency-Key"]]);
  expect(again.map(([id]) => id)).toEqual(["g2", "g3"]);
  expect(again[0]).toEqual(first[1]);
});

it("refuses to approve together what is ticked across two kinds, and says why", async () => {
  api.list.data = [
    approval("g1"),
    approval("g2"),
    approval("t1", { risk: "routine", tool: "model_set_status" }),
    approval("t2", { risk: "routine", tool: "model_set_status" }),
  ];
  const root = await open();
  const boxes = ticks(root);
  // Cards are listed in the order of their first proposal: the grants, then the routine changes.
  expect(boxes).toHaveLength(4);
  await press(boxes[0] as HTMLElement);
  await press(boxes[2] as HTMLElement);
  const together = button(document.body, "Approve together");
  // The reason is in the button's tip (approvals.board.bulk.mixed); nothing is sent for the part that is one kind.
  expect(together.disabled).toBe(true);
  expect(api.POST).not.toHaveBeenCalled();
});

it("shows the first proposal beside the queue on a wide window, and a drawer for the one pressed on a narrow one", async () => {
  api.list.data = [
    approval("a"),
    approval("b", { risk: "price", tool: "price_publish", reasons: [{ code: "always" }] }),
  ];
  const wideRoot = await open();
  expect(wideRoot.textContent).toContain("reason of a");
  expect(document.querySelector("dialog[open]")).toBeNull();
  await mounted.pop()?.();

  wide.matches = false;
  const narrowRoot = await open();
  expect(narrowRoot.textContent).not.toContain("reason of b");
  await press(
    [...narrowRoot.querySelectorAll("button")].find((one) => one.textContent?.includes("Account b")) as HTMLElement,
  );
  expect(document.querySelector("dialog[open]")?.textContent).toContain("reason of b");
});
