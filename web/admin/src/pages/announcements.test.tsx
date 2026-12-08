// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderInDom } from "../test-dom";
import Announcements from "./announcements";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock("@axiom/api", async (original) => (await import("../test-dom")).withAdminApi(original, api));
vi.mock("@axiom/app", async (original) => (await import("../test-dom")).signedIn(original, ["sites.manage"]));
vi.mock("../site-content-page", () => ({
  SiteContentPage: ({ children }: { children: (site: string, currency: string) => React.ReactNode }) =>
    children("site1", "USD"),
}));

type Row = AdminSchemas["AdminAnnouncement"];
const minute = 60_000;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();
const row = (id: string, state: Row["state"], starts: number, ends: number): Row => ({
  id,
  site_id: "site1",
  title: `Title ${id}`,
  body: `Body ${id}`,
  starts_at: at(starts),
  ends_at: at(ends),
  state,
});
const page = (data: Row[], next_cursor: string | null = null) => ({
  data: { data, next_cursor },
  response: new Response(null, { status: 200 }),
});
const failure = { response: new Response(null, { status: 500 }) };

// The list answers by the state asked for, as the server's filter does, 50 to a page. A state's second page is what
// `second` says when it is given (a pending or failed read), else the rest.
function serve(
  all: Row[],
  { showing, second, more }: { showing?: Promise<unknown>; second?: Promise<unknown>; more?: boolean } = {},
) {
  api.GET.mockImplementation((_: string, init: { params: { query: { state?: string; cursor?: string } } }) => {
    const { state, cursor } = init.params.query;
    if (state === "showing" && showing) return showing;
    if (cursor && second) return second;
    const rows = all.filter((one) => !state || one.state === state);
    const from = cursor ? 50 : 0;
    const left = rows.length > from + 50 || (more && !state);
    return Promise.resolve(page(rows.slice(from, from + 50), left ? "next" : null));
  });
}

const mounted: (() => Promise<void>)[] = [];
beforeEach(() => vi.useRealTimers());
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  vi.useRealTimers();
  vi.resetAllMocks();
});
async function open() {
  const { container, unmount } = await renderInDom(<Announcements />);
  mounted.push(unmount);
  return container;
}
// Time passes a minute at a time: the page's timer is set again only once its render has been committed.
const pass = async (minutes: number) => {
  for (let n = 0; n < minutes; n++) await act(async () => vi.advanceTimersByTimeAsync(minute));
};
// The buttons as a wide window shows them: a phone's copy of a row's actions, stacked under its title, is left out.
const buttons = (container: HTMLElement) =>
  [...container.querySelectorAll("button:not([data-stacked] *)")].map((b) => b.textContent);

it("finds the announcement showing now when newer scheduled ones fill the first page", async () => {
  const scheduled = Array.from({ length: 50 }, (_, n) => row(`s${n}`, "scheduled", 60 * minute + n, 90 * minute));
  serve([...scheduled, row("live", "showing", -minute, 30 * minute)], { more: true });
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("Title live"));
  expect(container.textContent).not.toContain("No announcement is showing now");
  expect(buttons(container)).toContain("Withdraw now");
});

it.each([
  ["is read", new Promise(() => {}), false],
  ["fails", Promise.resolve(failure), false],
])("does not say nothing is showing while the showing one %s", async (_, showing) => {
  serve([row("later", "scheduled", 60 * minute, 90 * minute)], { showing });
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("Title later"));
  await act(async () => {});
  expect(container.textContent).not.toContain("No announcement is showing now");
});

it("says nothing is showing when the server says so", async () => {
  serve([row("later", "scheduled", 60 * minute, 90 * minute)]);
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("No announcement is showing now"));
});

it("turns a waiting announcement to showing, and a showing one to ended, when its time comes", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  serve([row("soon", "scheduled", 10 * minute, 40 * minute)]);
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("Title soon"));
  expect(buttons(container)).toContain("Cancel");
  expect(buttons(container)).not.toContain("Withdraw");
  await pass(11);
  expect(buttons(container)).not.toContain("Cancel");
  expect(buttons(container).filter((label) => label === "Withdraw now")).toHaveLength(2);
  expect(container.textContent).toContain("in 29 minutes");
  await pass(30);
  expect(buttons(container)).not.toContain("Withdraw");
  expect(buttons(container)).not.toContain("Withdraw now");
  expect(container.textContent).toContain("No announcement is showing now");
});

const queue = (count: number) =>
  Array.from({ length: count }, (_, n) => row(`s${n}`, "scheduled", 60 * minute + n * minute, 300 * minute));

// The count and the soonest start are of every waiting announcement, not of the newest page of the list.
it("counts every announcement waiting to start, past the first page", async () => {
  serve(queue(60));
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("60 wait to start showing at"));
  expect(container.textContent).not.toContain("At least");
});

it("says at least while the waiting ones are not all in, and says nothing of none before they answer", async () => {
  serve(queue(60), { second: new Promise(() => {}) });
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("At least 50 wait to start showing"));
  expect(container.textContent).not.toMatch(/\d+ wait to start showing at/);
  expect(container.textContent).not.toContain("Once you publish one");
});

it("shows the failure of the waiting read, not a count", async () => {
  api.GET.mockImplementation((_: string, init: { params: { query: { state?: string } } }) =>
    Promise.resolve(init.params.query.state === "scheduled" ? failure : page(queue(3))),
  );
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("state.errorTitle"), { timeout: 15_000 });
  expect(container.textContent).not.toMatch(/wait to start showing/);
}, 20_000);

const live = (count: number, ends = 30 * minute) =>
  Array.from({ length: count }, (_, n) => row(`l${n}`, "showing", -60 * minute - n * minute, ends));

// What shows is counted over every page of its state, and "none" is said only of a whole read.
it("counts every announcement showing, past the first page", async () => {
  serve(live(51));
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("50 more are showing"));
  expect(container.textContent).not.toContain("At least");
});

it("says at least while the showing ones are not all in", async () => {
  serve(live(51), { second: new Promise(() => {}) });
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("At least 49 more are showing"));
});

it("does not say nothing is showing while pages of the showing ones are still to come", async () => {
  serve(live(51, -minute), { second: new Promise(() => {}) });
  const container = await open();
  await vi.waitFor(() => expect(container.textContent).toContain("Title l0"));
  await act(async () => {});
  expect(container.textContent).not.toContain("No announcement is showing now");
});
