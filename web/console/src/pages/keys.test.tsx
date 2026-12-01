// @vitest-environment jsdom
import type { Schemas } from "@axiom/api";
import { act, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { KeyFilters } from "../queries";
import { answer, choose, render, settle, setUpPages, submit } from "../testing";
import Keys from "./keys";
import { KeyFiltersDialog } from "./keys-filters";

// What the mocked console answers, which a test moves between reads: the account's keys, the filters the node says it
// applied, and every key the page writes back.
const api = vi.hoisted(() => ({
  keys: [] as Schemas["Key"][],
  filters: undefined as Schemas["KeyFilterEcho"] | undefined,
  asked: {} as Record<string, string | undefined>,
  sent: [] as Schemas["KeySettings"][],
  // Every write the page makes, in order, and the writes of the request allowance, which the node refuses when told to.
  order: [] as string[],
  rates: [] as Schemas["KeyRateLimit"][],
  rateRefusal: false,
  workspaces: [] as Schemas["Workspace"][],
  navigated: [] as { search: Record<string, string | undefined> }[],
  // What one key's own read answers: the server's truth, which the list may have missed, and whether that read works.
  single: undefined as Schemas["Key"] | undefined,
  readFails: false,
  usage: { buckets: [] } as Schemas["UsageStatistics"],
}));

const aKey = (over: Partial<Schemas["Key"]> = {}): Schemas["Key"] => ({
  id: "key_1",
  kind: "call",
  name: "Laptop",
  prefix: "sk-ax-v1-",
  last4: "1234",
  workspace_id: "ws_1",
  created_at: "2026-10-01T00:00:00Z",
  disabled: false,
  spend_limit: { amount: "20000000000", currency: "USD" },
  limit_remaining: { amount: "15000000000", currency: "USD" },
  limit_reset: "monthly",
  account_rate_requests: 6000,
  effective_rate_requests: 6000,
  ...over,
});

// A write replaces every setting the page sends, as the contract does, and answers with the key as it now is.
function apply(body: Schemas["KeySettings"], id: string) {
  api.keys = api.keys.map((key) => (key.id === id ? { ...key, ...body } : key));
  return api.keys.find((key) => key.id === id);
}

// Every write the page makes is recorded and replaces the settings it sends, as the contract does; a write of the request
// allowance replaces that alone, and the node refuses one when told to.
function write(
  path: string,
  { params, body }: { params: { path: { key_id: string } }; body: Schemas["KeySettings"] & Schemas["KeyRateLimit"] },
) {
  api.single = undefined;
  if (path.endsWith("/rate-limit")) {
    api.order.push("rate");
    api.rates.push(body);
    if (api.rateRefusal) {
      return answer(400, {
        error: { code: "invalid_request", message: "no", fields: [{ pointer: "/requests", message: "x" }] },
      });
    }
    api.keys = api.keys.map((key) =>
      key.id === params.path.key_id
        ? { ...key, rate_requests: body.requests ?? undefined, effective_rate_requests: body.requests ?? 6000 }
        : key,
    );
    return answer(
      200,
      api.keys.find((key) => key.id === params.path.key_id),
    );
  }
  api.order.push("settings");
  api.sent.push(body);
  return answer(200, apply(body, params.path.key_id));
}

// One key's own read, which the page makes before undoing a switch.
function readOne(_path: string, { params }: { params: { path: { key_id: string } } }) {
  if (api.readFails) {
    return answer(503, "unavailable");
  }
  return answer(200, api.single ?? api.keys.find((key) => key.id === params.path.key_id));
}

vi.mock("@axiom/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@axiom/api")>();
  return {
    ...actual,
    consoleApi: {
      ...actual.consoleApi,
      GET: vi.fn((path: string, options?: { params?: { path: { key_id: string } } }) => {
        switch (path) {
          case "/api/console/v1/keys/{key_id}":
            return readOne(path, options as { params: { path: { key_id: string } } });
          case "/api/console/v1/keys":
            return answer(200, { data: api.keys, filters: api.filters });
          case "/api/console/v1/workspaces":
            return answer(200, { data: api.workspaces });
          case "/api/console/v1/routing-presets":
            return answer(200, { data: [] });
          case "/api/console/v1/routing-default":
            return answer(200, { version: 0 });
          case "/api/console/v1/usage/statistics":
            return answer(200, api.usage);
          case "/api/console/v1/balance":
            return answer(500, "internal");
          default:
            return Promise.reject(new Error(`unexpected GET ${path}`));
        }
      }),
      PUT: vi.fn(write),
      DELETE: vi.fn(() => answer(200, undefined)),
    },
  };
});

// The page reads its filters from the address and writes them back; here the address is the test's own object, and a
// link is the text it would carry.
vi.mock("@tanstack/react-router", () => ({
  useSearch: () => api.asked as KeyFilters,
  useNavigate: () => (to: { search: Record<string, string | undefined> }) => {
    api.navigated.push(to);
    return Promise.resolve();
  },
  Link: (props: { children: ReactNode }) => props.children,
}));

vi.mock("@axiom/app", async (importOriginal) => (await import("../testing")).everyPermission(importOriginal));

setUpPages();

beforeEach(() => {
  api.keys = [aKey()];
  api.workspaces = [];
  api.navigated = [];
  api.filters = undefined;
  api.asked = {};
  api.sent = [];
  api.order = [];
  api.rates = [];
  api.rateRefusal = false;
  api.single = undefined;
  api.readFails = false;
  api.usage = { buckets: [] };
});

// Opens a key, flips its switch and saves, as a user does.
async function toggle(container: HTMLElement) {
  const detail = await openKey(container);
  await act(async () => {
    (detail.querySelector('input[name="disabled"]') as HTMLInputElement).click();
  });
  await submit(detail.querySelector("form") as HTMLFormElement);
}

const undoButton = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].find((button) => button.textContent === "keys.board.undo");

async function open() {
  const page = await render(<Keys />);
  await settle();
  return page.container;
}

// The row a key is shown in, clicked as a user clicks it.
async function openKey(container: HTMLElement, index = 0) {
  const row = container.querySelectorAll("tbody tr")[index] as HTMLElement;
  await act(async () => {
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
  return container.querySelector("dialog") as HTMLElement;
}

it("shows the rows a node applied the filters to", async () => {
  api.asked = { name: "Lap" };
  api.filters = { name: "Lap" };
  expect((await open()).textContent).toContain("Laptop");
});

// The address can carry parameters that are not key filters (a link that kept x=1): they narrow nothing, so the list is
// the account's keys rather than an unfiltered answer to a filter nobody set.
it("ignores address parameters that are not key filters", async () => {
  api.asked = { x: "1" } as unknown as KeyFilters;
  const text = (await open()).textContent ?? "";
  expect(text).toContain("Laptop");
  expect(text).not.toContain("keys.filtersUnavailable.title");
});

// A node before key filters ignores the parameters and echoes none: its list is every key, and showing it as the
// filtered result would say the filters matched rows they never saw.
it("shows no rows from a node that did not apply the filters", async () => {
  api.asked = { name: "nothing-matches" };
  api.filters = undefined;
  const text = (await open()).textContent ?? "";
  expect(text).not.toContain("Laptop");
  expect(text).toContain("keys.filtersUnavailable.title");
});

// Switching a key off, then changing its settings: the second save moves the key on, so the offer to switch it back is
// withdrawn rather than left holding settings the key no longer has.
it("offers a switch back only until the key is saved again", async () => {
  const container = await open();
  await toggle(container);
  expect(api.sent[0]).toMatchObject({ disabled: true });
  expect(undoButton(container)).toBeDefined();

  const again = await openKey(container);
  await act(async () => {
    (again.querySelector('input[name="spend_limit"]') as HTMLInputElement).value = "7.5";
  });
  await submit(again.querySelector("form") as HTMLFormElement);
  expect(api.sent[1]).toMatchObject({ spend_limit: { amount: "7500000000" } });
  expect(undoButton(container)).toBeUndefined();
});

// The list may have missed a save (its own read failed): the undo reads the key first, so it writes what the server has
// now and never what the list still shows.
it("undoes a switch on what the server has now, and writes nothing when that read fails", async () => {
  const container = await open();
  await toggle(container);

  // The server holds a limit the list never saw; the undo must not put the list's 20 back.
  api.single = { ...(api.keys[0] as Schemas["Key"]), spend_limit: { amount: "7500000000", currency: "USD" } };
  await act(async () => {
    (undoButton(container) as HTMLButtonElement).click();
  });
  await settle();
  expect(api.sent[1]).toMatchObject({ disabled: false, spend_limit: { amount: "7500000000" } });

  // A switch is offered again, and this time the key cannot be read: nothing is written, and the page says why.
  await toggle(container);
  const written = api.sent.length;
  api.readFails = true;
  await act(async () => {
    (undoButton(container) as HTMLButtonElement).click();
  });
  await settle();
  expect(api.sent).toHaveLength(written);
  expect(container.textContent).toContain("errors.unavailable");
});

// The workspace choice is one, and what the user picks is what the address and the request carry.
it("offers one workspace choice and keeps the one chosen", async () => {
  const workspace = (id: string, name: string): Schemas["Workspace"] =>
    ({
      id,
      name,
      is_default: id === "ws_1",
      disabled: false,
      created_at: "2026-10-01T00:00:00Z",
    }) as Schemas["Workspace"];
  api.workspaces = [workspace("ws_1", "Personal"), workspace("ws_2", "Team")];
  const page = await render(<KeyFiltersDialog filters={{}} onClose={() => {}} />);
  const choices = page.container.querySelectorAll('select[name="workspace_id"]');
  expect(choices).toHaveLength(1);
  await choose(choices[0] as HTMLSelectElement, "ws_2");
  await submit(page.container.querySelector("form") as HTMLFormElement);
  expect(api.navigated.at(-1)).toMatchObject({ search: { workspace_id: "ws_2" } });
});

// Saves the open key's form after setting the expiry field (untouched when undefined) and the name, and returns what the
// page sent.
async function saveWith(container: HTMLElement, fields: { expires_at?: string; name?: string }) {
  const detail = await openKey(container);
  await act(async () => {
    for (const [name, value] of Object.entries(fields)) {
      (detail.querySelector(`input[name="${name}"]`) as HTMLInputElement).value = value;
    }
  });
  await submit(detail.querySelector("form") as HTMLFormElement);
  return api.sent.at(-1);
}

// The expiry is a setting like the others (the contract replaces them all): what the key has goes back as the API gave
// it, so a key that has expired can be renamed without being given a new date; a new time is sent as an instant, and an
// emptied field removes it.
it("keeps the expiry the key has to the second, however the field rounds it", async () => {
  api.keys = [aKey({ expires_at: "2026-10-02T03:04:05.678Z" })];
  const sent = await saveWith(await open(), { name: "Renamed" });
  expect(sent).toMatchObject({ name: "Renamed", expires_at: "2026-10-02T03:04:05.678Z" });
});

it("sends a new expiry as an instant and removes it when the field is emptied", async () => {
  api.keys = [aKey({ expires_at: "2026-10-02T03:04:05Z" })];
  const container = await open();
  const moved = await saveWith(container, { expires_at: "2099-01-02T03:04" });
  expect(moved?.expires_at).toBe(new Date("2099-01-02T03:04").toISOString());
  const cleared = await saveWith(container, { expires_at: "" });
  expect(cleared?.expires_at).toBeUndefined();
});

// A management key cannot lose its expiry: the form says so before it asks.
it("keeps a management key from being saved without an expiry", async () => {
  api.keys = [aKey({ kind: "management", expires_at: "2099-01-02T03:04:05Z" })];
  const container = await open();
  const sent = await saveWith(container, { expires_at: "" });
  expect(sent).toBeUndefined();
  expect(container.textContent).toContain("keys.form.expiresRequired");
});

// The detail says what it can of a call key's spending and rate limit from what the page has.
it("shows the month's spending, the runway and the rate limit", async () => {
  const today = new Date().toISOString().slice(0, 10);
  api.keys = [
    aKey({
      limit_reset: undefined,
      limit_remaining: { amount: "1000000000", currency: "USD" },
      daily_spend: [{ date: today, amount: { amount: "700000000", currency: "USD" } }],
    }),
  ];
  api.usage = { buckets: [{ at: `${today}T00:00:00Z`, metrics: { spend: { amount: "700000000", currency: "USD" } } }] };
  const container = await open();
  const detail = await openKey(container);
  const text = detail.textContent ?? "";
  expect(text).toContain("keys.detail.runway");
  expect(text).toContain("keys.detail.viewUsage");
  expect(text).toContain("keys.detail.viewLogs");
  expect(text).toContain("keys.detail.rate.perMinute");
  expect(text).toContain("keys.detail.rate.account");
  expect(detail.querySelector('[role="img"]')).not.toBeNull();
});

// The rate row says what applies and why: the account's when the key has none, the key's own, the account's again when
// the key's own is looser (an administrator's setting), or no limit at all.
it.each([
  ["follows the account", {}, "keys.detail.rate.account"],
  ["is the key's own", { rate_requests: 50, effective_rate_requests: 50 }, "keys.detail.rate.key"],
  ["is held to the account's", { rate_requests: 9000, effective_rate_requests: 6000 }, "keys.detail.rate.held"],
  ["is unlimited", { account_rate_requests: 0, effective_rate_requests: 0 }, "keys.detail.rate.unlimited"],
  [
    "cannot be read",
    { effective_rate_requests: undefined, account_rate_requests: undefined },
    "keys.detail.rate.unavailable",
  ],
] as const)("shows a rate limit that %s", async (_name, over, text) => {
  api.keys = [aKey(over)];
  const detail = await openKey(await open());
  expect(detail.textContent).toContain(text);
  expect(detail.textContent).toContain("keys.detail.rate.name");
});

// A management key has no request allowance: neither the row nor the field is there.
it("offers no rate limit for a management key", async () => {
  api.keys = [aKey({ kind: "management", expires_at: "2099-01-02T03:04:05Z", effective_rate_requests: undefined })];
  const detail = await openKey(await open());
  expect(detail.textContent).not.toContain("keys.detail.rate.name");
  expect(detail.querySelector('input[name="rate_requests"]')).toBeNull();
});

async function saveRate(text: string) {
  const detail = await openKey(await open());
  await act(async () => {
    (detail.querySelector('input[name="rate_requests"]') as HTMLInputElement).value = text;
  });
  await submit(detail.querySelector("form") as HTMLFormElement);
  return detail;
}

// A changed allowance is written alone and first, a number as a number and an emptied field as the account's again; a
// form that did not change it writes none, so saving another setting never touches what an administrator set.
it("writes the request allowance first, only when it changed", async () => {
  await saveRate("50");
  expect(api.rates).toEqual([{ requests: 50 }]);
  expect(api.order).toEqual(["rate", "settings"]);

  api.order = [];
  api.rates = [];
  await saveRate("");
  expect(api.rates).toEqual([{ requests: null }]);

  api.order = [];
  api.rates = [];
  api.keys = [aKey({ rate_requests: 7, effective_rate_requests: 7 })];
  await saveRate("7");
  expect(api.rates).toEqual([]);
  expect(api.order).toEqual(["settings"]);
});

it("refuses an allowance that is not a whole number before asking", async () => {
  const detail = await saveRate("1.5");
  expect(api.order).toEqual([]);
  expect(detail.textContent).toContain("keys.form.rateInvalid");
});

// The node refuses an allowance above the account's: nothing else is saved after it, and the form stays open.
it("saves nothing else when the allowance is refused", async () => {
  api.rateRefusal = true;
  const detail = await saveRate("9000");
  expect(api.order).toEqual(["rate"]);
  expect(api.sent).toEqual([]);
  expect(detail.isConnected).toBe(true);
});
