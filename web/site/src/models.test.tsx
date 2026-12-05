// @vitest-environment jsdom
import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../packages/ui/src/i18n";
import { clearCompare, readCompare } from "./home/models/compare-store";
import en from "./locales/en";
import zh from "./locales/zh";
import { Models } from "./models";

// The models list and a model's page against answers of the models API: what the visitor sees change as they filter,
// sort, switch the view and pick models to compare, and a model's page with every figure and with none.

const request = vi.hoisted(() => vi.fn());
vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: request, POST: vi.fn() },
}));

const usd = (input: string, output: string, cache?: string) => ({
  currency: "USD",
  basis: [],
  rates: [["input", input], ["output", output], ...(cache ? [["cache_read", cache]] : [])].map(([item, amount]) => ({
    service_tier: "standard",
    item,
    unit: "token",
    amount: "0",
    headline: true,
    display_amount: amount,
    display_per: 1_000_000,
  })),
});
const endpoint = (name: string) => ({
  name,
  context_length: 1,
  max_output: 1,
  streams: true,
  abilities: [],
  verified: true,
});
const model = (id: string, extra: object) => ({
  id,
  name: id.split("/")[1],
  author: id.split("/")[0],
  context_length: 200_000,
  max_output: 64_000,
  streams: true,
  abilities: [],
  ...extra,
});
const models = [
  model("acme/sonnet", {
    author_name: "Acme",
    released: "2026-09-29",
    type: "text",
    abilities: ["tools", "prompt_cache"],
    input_modalities: ["text", "image"],
    reference_pricing: usd("3", "15", "0.3"),
    endpoints: [endpoint("north"), endpoint("south")],
    description_zh: "写代码最稳的一个。",
  }),
  model("acme/haiku", {
    author_name: "Acme",
    type: "text",
    reference_pricing: usd("0.8", "4"),
    endpoints: [endpoint("north")],
  }),
  model("beta/painter", {
    author_name: "Beta",
    type: "image",
    output_modalities: ["image"],
    endpoints: [endpoint("east")],
  }),
  ...["c", "d", "e"].map((n) => model(`gamma/${n}`, { author_name: "Gamma", type: "text" })),
];
const stats = {
  through: "2026-12-03",
  data: [
    {
      model: "acme/sonnet",
      tokens_week: 1_200_000_000,
      first_token_ms_p50: 820,
      tokens_per_second_p50: 80,
      week_change: 0.12,
      rank: 1,
      share: 0.4,
      availability: { counted: 10000, failed: 5 },
    },
  ],
};
const detail = {
  model: "acme/sonnet",
  through: "2026-12-03",
  daily_usage: [{ day: "2026-12-03", line: "north", requests: 10, input: 100, cache_read: 50, output: 20 }],
  availability: [
    { day: "2026-12-03", counted: 100, failed: 0 },
    { day: "2026-12-03", line: "north", counted: 60, failed: 1 },
  ],
  incidents: [{ day: "2026-12-02", line: "south", counted: 100, failed: 9, rescued_by: "north" }],
  lines: [{ line: "north", first_token_ms_p50: 700, tokens_per_second_p50: 90, share_24h: 0.62 }],
  cache: [],
};

function ok(data: unknown) {
  return { data, response: new Response() };
}
const missing = { data: undefined, response: new Response(null, { status: 404 }) };
let answers: Record<string, unknown>;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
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
  answers = {
    "/models": { data: models },
    "/models/stats": stats,
    "/stats": detail,
    "/price-changes": { data: [] },
    "/lines": { data: [] },
    "/speed": { window: "24h", since: "", until: "", series: [] },
  };
  request.mockImplementation(async (path: string) => {
    if (path.endsWith("/session")) return { data: undefined, response: new Response(null, { status: 401 }) };
    const key = Object.keys(answers).find(
      (end) => path.endsWith(end) && (end !== "/stats" || path.includes("{author}")),
    );
    return key && answers[key] !== undefined ? ok(answers[key]) : missing;
  });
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

async function open(path: string) {
  window.history.replaceState(null, "", path);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <Models />
      </I18nextProvider>,
    ),
  );
}

const text = () => host.textContent ?? "";
const button = (name: string) => [...host.querySelectorAll("button")].find((el) => el.textContent?.startsWith(name));
const type = async (input: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

it("counts the models and their makers, and every count follows the filters", async () => {
  await open("/models");
  expect(text()).toContain("共 6 个模型，来自 3 家");
  expect(button("图片")?.textContent).toBe("图片1");
  await type(host.querySelector('input[type="search"]') as HTMLInputElement, "acme");
  expect(text()).toContain("找到 2 个模型，来自 1 家");
  expect(window.location.search).toBe("?q=acme");
  expect(button("图片")?.textContent).toBe("图片0");
  await act(async () => button("图片")?.click());
  expect(text()).toContain("没有符合条件的模型。");
  await act(async () => button("清除筛选")?.click());
  expect(text()).toContain("共 6 个模型");
  expect(window.location.search).toBe("");
});

it("reads a line from the address, as the lines page links to it, and drops the condition from its chip", async () => {
  await open("/models?line=south");
  expect(text()).toContain("找到 1 个模型，来自 1 家");
  await act(async () => (host.querySelector('[aria-label="去掉条件：south"]') as HTMLButtonElement).click());
  expect(text()).toContain("共 6 个模型");
});

it("sorts, switches to the table and back, and shows「—」for what Axiom has not seen", async () => {
  await open("/models?sort=hot");
  const names = () => [...host.querySelectorAll("article a")].map((a) => a.textContent);
  expect(names()[0]).toBe("sonnet");
  await act(async () => (host.querySelector('input[value="table"]') as HTMLInputElement).click());
  expect(window.location.search).toContain("view=table");
  expect(host.querySelector("article")).toBeNull();
  expect(text()).toContain("12 亿");
  expect(text()).toContain("—");
});

it("picks up to four models to compare and refuses a fifth", async () => {
  await open("/models");
  const ticks = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"][aria-label^="加入对比"]')];
  expect(ticks).toHaveLength(6);
  for (const tick of ticks.slice(0, 2)) await act(async () => tick.click());
  expect(text()).toContain("还能加 2 个");
  for (const tick of ticks.slice(2, 5)) await act(async () => tick.click());
  expect(readCompare()).toHaveLength(4);
  expect(text()).toContain("最多对比 4 个模型，先去掉一个");
  expect(text()).toContain("最多 4 个");
});

it("draws a model's page with every figure it has", async () => {
  await open("/models/acme/sonnet");
  for (const heading of ["线路", "价格", "性能", "可用率", "评测", "能力", "调用", "用量", "常见问题"]) {
    expect([...host.querySelectorAll("h2")].map((h) => h.textContent)).toContain(heading);
  }
  expect(text()).toContain("2026 年 9 月 29 日 发布");
  expect(text()).toContain("输入文本、图片，输出文本");
  expect(text()).toContain("这个模型有 2 条线路，价格都一样。");
  expect(text()).toContain("价格和 Acme 的官方价一致。");
  expect(text()).toContain("62%");
  expect(text()).toContain("south 有 9.0% 的请求失败，这些请求自动换到「north」重试成功。");
  expect(text()).toContain("评测的数据来源还没有接入，得分待定。");
  expect(text()).not.toContain("默认走");
});

it("shows the paid average price as 待定, not a figure computed from list prices", async () => {
  await open("/models/acme/sonnet");
  const figures = [...host.querySelectorAll("dl > div")].map((div) => div.textContent);
  expect(figures).toContain("实际平均待定");
  expect(figures).toContain("比标价省待定");
  expect(text()).not.toContain("虚线是标价");
});

it("lists no endpoint for an image model, since the gateway serves none", async () => {
  await open("/models/beta/painter");
  expect(text()).not.toContain("/v1/images/generations");
  expect(text()).not.toContain("/v1/chat/completions");
  expect(text()).toContain("这类模型的调用接口还没有提供。");
  await open("/models/acme/sonnet");
  expect(text()).toContain("/v1/chat/completions");
});

it("draws a model's page whose statistics are missing with「—」, never 0", async () => {
  answers["/models/stats"] = undefined;
  answers["/stats"] = undefined;
  await open("/models/acme/haiku");
  expect(text()).toContain("目前只有这一条线路");
  expect(text()).toContain("最近 90 天还没有经过 Axiom 的请求。");
  const facts = [...host.querySelectorAll("dl dd")].map((dd) => dd.textContent);
  expect(facts).toContain("—");
  expect(facts).not.toContain("0");
});

it("says a model the site does not have is not there", async () => {
  await open("/models/acme/nothing");
  expect(text()).toContain("这个站点没有这个模型。");
});
