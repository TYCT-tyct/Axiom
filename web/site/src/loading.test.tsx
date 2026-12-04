// @vitest-environment jsdom
import i18next from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../packages/ui/src/i18n";
import { clearCompare } from "./home/models/compare-store";
import en from "./locales/en";
import zh from "./locales/zh";
import { Compare } from "./model-pages/compare";
import { Discover } from "./model-pages/discover";
import { Evals } from "./model-pages/evals";
import { Lines } from "./model-pages/lines";
import { Rankings } from "./model-pages/rankings";
import { Speed } from "./model-pages/speed";
import { Models } from "./models";

// What the models pages draw while their data is on its way: nothing for the first 300ms, then the page's own layout as a
// skeleton (hidden from assistive technology, out of reach) with a status that says it loads; a read that failed is the
// error state, never a skeleton; what arrived replaces the skeleton, whole.

const request = vi.hoisted(() => vi.fn());
vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: request, POST: vi.fn() },
}));

const rate = (item: string, display: string) => ({
  item,
  service_tier: "standard",
  unit: "token",
  amount: "0",
  headline: true,
  display_amount: display,
  display_per: 1_000_000,
});
const model = (id: string) => ({
  id,
  name: id.split("/")[1],
  author: id.split("/")[0],
  context_length: 1000,
  streams: true,
  abilities: ["tools"],
  endpoints: [],
  type: "text",
  reference_pricing: { currency: "USD", basis: [], rates: [rate("input", "3"), rate("output", "15")] },
});
const answers: Record<string, unknown> = {
  "/api/console/v1/models": { data: [model("acme/big"), model("nova/small")] },
  "/api/console/v1/models/stats": {
    through: "2026-12-02",
    data: [{ model: "acme/big", tokens_week: 900, share: 0.9 }],
  },
  "/api/console/v1/lines": {
    data: [
      { id: "aa", name: "Alpha", region: "US", trains_on_requests: "no", retention_days: 0, models: ["acme/big"] },
    ],
  },
};
const noSession = { data: undefined, response: new Response(null, { status: 401 }) };

// How each read answers: its answer, a failure, or no answer yet (held until release).
let mode: "pending" | "failed";
let held: (() => void)[];
const release = () =>
  act(async () => {
    for (const send of held.splice(0)) send();
  });
const reply = (path: string) => {
  const key = Object.keys(answers).find((end) => path === end || path.endsWith(end));
  return key && mode !== "failed"
    ? { data: answers[key], response: new Response() }
    : { data: undefined, response: new Response(null, { status: 500 }) };
};
const answer = (path: string) => {
  if (path.endsWith("/session")) return Promise.resolve(noSession);
  if (mode === "failed") return Promise.resolve(reply(path));
  return new Promise((resolve) => held.push(() => resolve(reply(path))));
};

let host: HTMLElement;
let root: Root;

beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom lays nothing out and has no ResizeObserver; the type tabs' selection block watches its tabs with one
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("min-width"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  localStorage.setItem("axiom.language", "zh");
  startI18n("site", { en, zh });
  clearCompare();
  mode = "pending";
  held = [];
  request.mockImplementation(answer);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  request.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(page: ReactNode, path: string) {
  window.history.replaceState(null, "", path);
  await act(async () => root.render(<I18nextProvider i18n={i18next}>{page}</I18nextProvider>));
}
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const skeleton = () => host.querySelector<HTMLElement>("[data-loading]");
// What a reader or a script that follows what is shown can reach: the page without the parts hidden from assistive technology.
const shown = () => {
  const copy = host.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy;
};
const headings = (level: "h1" | "h2") => [...shown().querySelectorAll(level)].map((one) => one.textContent);

const pages: [string, string, ReactNode][] = [
  ["the models list", "/models", <Models key="list" />],
  ["a model's page", "/models/acme/big", <Models key="detail" />],
  ["线路", "/models/lines", <Lines key="lines" />],
  ["发现", "/models/discover", <Discover key="discover" />],
  ["对比", "/models/compare", <Compare key="compare" />],
  ["模型排行", "/rankings/models", <Rankings key="rank" />],
  ["速度排行", "/rankings/speed", <Speed key="speed" />],
  ["评测", "/rankings/evals", <Evals key="evals" />],
];

it.each(pages)(
  "%s: no skeleton in the first 300ms, then its layout as a skeleton nobody can reach",
  async (_, path, page) => {
    await open(page, path);
    await wait(299);
    expect(skeleton()).toBeNull();
    await wait(1);
    const look = skeleton();
    expect(look).not.toBeNull();
    expect(look?.getAttribute("aria-hidden")).toBe("true");
    expect(look?.hasAttribute("inert")).toBe(true);
    expect([...host.querySelectorAll('[role="status"]')].map((one) => one.textContent)).toContain("正在加载");
    // a real layout: it holds the page's own parts, not a few lines of text
    expect(look?.querySelectorAll("*").length).toBeGreaterThan(15);
  },
);

it.each(pages)("%s: a failed read is the error state, never a skeleton", async (_, path, page) => {
  mode = "failed";
  await open(page, path);
  await wait(1000);
  expect(skeleton()).toBeNull();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  // the error takes over the page: it is the one h1, and the page's own title, lede and actions are not drawn
  expect(headings("h1")).toEqual(["没能加载"]);
  expect(headings("h2")).not.toContain("没能加载");
});

it.each(pages)("%s: nothing in the skeleton links anywhere", async (_, path, page) => {
  await open(page, path);
  await wait(300);
  expect(skeleton()?.querySelector("a[href]")).toBeNull();
  expect(host.innerHTML).not.toMatch(/href="[^"]*\/m\d\/m\d/);
});

it("线路: the count and the filters are drawn only once the lines are read", async () => {
  const counted = /共 \d+ 条线路|找到 \d+ 条线路/;
  await open(<Lines />, "/models/lines");
  expect(shown().textContent).not.toMatch(counted);
  await wait(300);
  expect(shown().textContent).not.toMatch(counted);
  expect(shown().querySelector("aside")?.textContent ?? "").not.toMatch(/\d/);
  await release();
  await wait(400);
  expect(shown().textContent).toContain("共 1 条线路");
});

it("线路: a failed read leaves no count and no filter", async () => {
  mode = "failed";
  await open(<Lines />, "/models/lines");
  await wait(1000);
  expect(shown().textContent).not.toMatch(/\d+ 条线路/);
  expect(shown().querySelector("aside")).toBeNull();
});

it("对比: models can be added only once the catalogue is read, and never say none found before", async () => {
  const add = () => [...shown().querySelectorAll("button")].filter((one) => one.textContent?.includes("加一个模型"));
  await open(<Compare />, "/models/compare");
  expect(add()).toHaveLength(0);
  await wait(300);
  expect(add()).toHaveLength(0);
  expect(shown().textContent).not.toContain("没有找到");
  await release();
  await wait(400);
  expect(add().length).toBeGreaterThan(0);
});

it("对比: a failed catalogue offers no model to add", async () => {
  mode = "failed";
  await open(<Compare />, "/models/compare");
  await wait(1000);
  expect([...shown().querySelectorAll("button")].some((one) => one.textContent?.includes("加一个模型"))).toBe(false);
});

it("a model's page: a model the site does not have is the page's h1", async () => {
  await open(<Models />, "/models/acme/missing");
  await wait(300);
  await release();
  await wait(400);
  expect(headings("h1")).toEqual(["这个站点没有这个模型。"]);
});

it("the models list: what arrived replaces the skeleton, with the real count and no placeholder", async () => {
  await open(<Models />, "/models");
  await wait(300);
  expect(skeleton()).not.toBeNull();
  await release();
  // shown at least 400ms once shown, so it does not blink
  await wait(399);
  expect(skeleton()).not.toBeNull();
  await wait(1);
  expect(skeleton()).toBeNull();
  expect(host.textContent).toContain("共 2 个模型");
  expect(host.textContent).not.toContain("0000");
});
