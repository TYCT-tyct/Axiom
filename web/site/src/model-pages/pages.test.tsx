// @vitest-environment jsdom
import i18next from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import { Compare } from "./compare";
import { Discover } from "./discover";
import { Evals } from "./evals";
import { Lines } from "./lines";
import { Rankings } from "./rankings";
import { Speed } from "./speed";

const request = vi.hoisted(() => vi.fn());
vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: request },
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
const model = (id: string, input: string, output: string) => ({
  id,
  name: id.split("/")[1],
  author: id.split("/")[0],
  context_length: 1000,
  max_output: 100,
  streams: true,
  abilities: ["tools"],
  endpoints: [],
  type: "text",
  reference_pricing: { currency: "USD", basis: [], rates: [rate("input", input), rate("output", output)] },
});
const models = [model("acme/big", "3", "15"), model("nova/small", "0.1", "0.4")];
const stats = {
  through: "2026-12-02",
  data: [
    { model: "acme/big", tokens_week: 900, share: 0.9, tokens_per_second_p50: 60, first_token_ms_p50: 800 },
    { model: "nova/small", tokens_week: 100, share: 0.1, tokens_per_second_p50: 200, first_token_ms_p50: 300 },
  ],
};
const lines = {
  data: [
    { id: "aa", name: "Alpha", region: "US", trains_on_requests: "no", retention_days: 0, models: ["acme/big"] },
    { id: "bb", name: "Beta", region: "US", trains_on_requests: "no", retention_days: 30, models: ["acme/big"] },
  ],
};

const ok = (data: unknown) => ({ data, response: new Response() });
const answers: Record<string, unknown> = {
  "/api/console/v1/models": { data: models },
  "/api/console/v1/models/stats": stats,
  "/api/console/v1/lines": lines,
  "/api/console/v1/models/{author}/{name}/speed": { window: "7d", since: "", until: "", series: [] },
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
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  localStorage.setItem("axiom.language", "zh");
  startI18n("site", { en, zh });
  request.mockImplementation(async (path: string) =>
    path in answers ? ok(answers[path]) : { data: undefined, response: new Response(null, { status: 401 }) },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  request.mockReset();
  vi.unstubAllGlobals();
});

async function mount(page: ReactNode, path: string) {
  window.history.replaceState(null, "", path);
  await act(async () => root.render(<I18nextProvider i18n={i18next}>{page}</I18nextProvider>));
}
const text = () => host.textContent ?? "";
const button = (name: string) => [...host.querySelectorAll("button")].find((el) => el.textContent?.includes(name));

it("shows evaluations as 待定 with no score, since no node sends scores", async () => {
  await mount(<Evals />, "/rankings/evals");
  expect(text()).toContain("评测得分还没有数据来源");
  expect(host.querySelector('ul[aria-label="各项得分"]')).toBeNull();
  expect(text()).toMatch(/参与的模型待定/);
});

it("picks the discover starting points from real data and leaves the scored ones 待定", async () => {
  await mount(<Discover />, "/models/discover");
  expect(text()).toContain("本周用得最多：big");
  for (const tile of ["最划算", "最强开源", "最强编程"]) {
    expect(text()).toContain(tile);
  }
  expect(text()).toContain("评测得分还没有来源");
  // the fastest tile is the model with the highest output speed
  const links = [...host.querySelectorAll('a[href="/models/nova/small?from=discover"]')].map((a) => a.textContent);
  expect(links).toContain("最快Nsmall200 token/秒首字 0.30 秒");
});

it("filters lines by data policy and clears back from the empty state", async () => {
  await mount(<Lines />, "/models/lines");
  const rows = () => host.querySelectorAll('ul[aria-label="线路"] > li').length;
  expect(rows()).toBe(2);
  expect(host.querySelector('a[href="/models?line=aa"]')).not.toBeNull();
  const notKept = [...host.querySelectorAll<HTMLInputElement>('aside input[type="checkbox"]')][1];
  await act(async () => notKept?.click());
  expect(rows()).toBe(1);
  expect(text()).toContain("找到 1 条线路");
  const search = host.querySelector<HTMLInputElement>('input[aria-label="搜索线路"]');
  await act(async () => {
    if (search) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "zzz");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  expect(text()).toContain("没有符合条件的线路。");
  await act(async () => button("清除筛选")?.click());
  expect(rows()).toBe(2);
});

it("ranks speed without a test location switch and says the split is 待定", async () => {
  await mount(<Speed />, "/rankings/speed");
  expect(text()).toContain("按测速地点");
  expect(button("中国香港")).toBeUndefined();
  const order = [...host.querySelectorAll('ul[aria-label="最快的模型"] a')].map((a) => a.getAttribute("href"));
  expect(order).toEqual(["/models/nova/small?from=speed", "/models/acme/big?from=speed"]);
});

it("offers sets when nothing is picked and marks the best of each row once models are", async () => {
  await mount(<Compare />, "/models/compare");
  expect(text()).toContain("最便宜");
  expect(text()).toContain("还没有数据能挑出这一组");
  await act(async () => button("最便宜")?.click());
  expect(window.location.search).toBe(`?ids=${encodeURIComponent("nova/small,acme/big")}`);
  expect(text()).toContain("$0.1");
  expect(text()).toContain("最快");
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="从对比里去掉 big"]')?.click());
  expect(window.location.search).toBe(`?ids=${encodeURIComponent("nova/small")}`);
});

// A form the frame opens: the open dialog that carries the form's title.
const openForm = (title: string) =>
  [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].find((d) => d.getAttribute("aria-label") === title);

it.each([
  ["/models/lines", <Lines key="a" />],
  ["/models/discover", <Discover key="b" />],
  ["/models/compare", <Compare key="c" />],
  ["/rankings/models", <Rankings key="d" />],
  ["/rankings/speed", <Speed key="e" />],
  ["/rankings/evals", <Evals key="f" />],
] as [string, ReactNode][])("opens the feedback form from the foot of %s", async (path, page) => {
  await mount(page, path);
  expect(host.querySelector('a[href="#feedback"]')).toBeNull();
  await act(async () => button("告诉我们")?.click());
  expect(openForm("页面上的数字有误，或者有地方看不懂？")).toBeDefined();
});

it("opens the feedback form for a missing language from the language list", async () => {
  await mount(<Evals />, "/rankings/evals");
  await act(async () => host.querySelector<HTMLElement>('button[aria-label^="选择语言"]')?.click());
  await act(async () =>
    [...document.querySelectorAll("button")].find((el) => el.textContent?.includes("没有你要的语言"))?.click(),
  );
  expect(openForm("告诉我们你要的语言")).toBeDefined();
});
