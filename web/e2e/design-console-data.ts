import type { Page } from "@playwright/test";
import { aKey, aPreset, type MockState, type Schemas } from "./console-data.ts";
import { loading } from "./design/stage.ts";

// The AxApp boards' own demo data, read from the open board, and one adapter per API shape that turns the board's rows
// into the mocked console API's, so a design scene's lists hold what the board draws and compare whole
// (design-map.ts). Only design scenes use these: the other specs keep their own fixtures.

// yuan turns the board's "¥121.60" into the contract's nano-units: nine decimals, no float.
function yuan(text: string): Schemas["Money"] {
  const [whole = "0", fraction = ""] = text.replaceAll(/[^\d.]/g, "").split(".");
  return { amount: `${whole}${fraction.padEnd(9, "0")}`.replace(/^0+(?=\d)/, ""), currency: "CNY" };
}

// The bar and the billing hero both show this personal account's available balance.
export async function boardBalance(state: MockState, board: Page) {
  const available = yuan(await board.locator(".p-bill .sxP .qbig.xl").first().innerText());
  state.balance.available = available;
  state.balance.balance = {
    ...available,
    amount: String(BigInt(available.amount) + BigInt(state.balance.reserved.amount)),
  };
}

// ago turns the board's 刚刚 or 现在, 43 分钟前, 5 小时前, 昨天 or 32 天前 into an instant before the scene's now. A page draws its list while
// its clock still runs towards the scene's moment, up to `loading` before it (stage.ts), so the time is counted back
// from that start: 43 分钟前 stays 43 minutes.
function ago(text: string, now: Date): string {
  const [, count = "1", unit = text] = text.match(/^(\d+) (.+)$/) ?? [];
  const per = ({ 刚刚: 0, 现在: 0, 昨天: 1440, 分钟前: 1, 小时前: 60, 天前: 1440 } as Record<string, number>)[unit];
  if (per === undefined) throw new Error(`the board's time "${text}" has no instant here`);
  return new Date(now.getTime() - loading - Number(count) * per * 60_000).toISOString();
}

const day = 86_400_000;
// The forecast uses the seven complete days before the board's date.
export async function boardRunway(state: MockState, board: Page, now: Date) {
  const hint = await board.locator(".p-bill > .sxP .qhl > p").textContent();
  const amount = hint?.match(/¥[\d.]+/)?.[0];
  const example = state.statementDaily[0];
  if (!amount || !example) throw new Error("the billing scene needs a daily spend");
  state.statementDaily = Array.from({ length: 7 }, (_, i) => ({
    ...example,
    day: new Date(now.getTime() - (i + 1) * day).toISOString().slice(0, 10),
    spent: yuan(amount),
  }));
}

// The sparkline's box (console keys-data.ts): the highest of the 14 days at y 3, a day without spending on the floor at 18.
const [chartTop, chartBottom] = [3, 18];

// dailySpend turns the board's sparkline back into 14 days of spend, oldest first, ending today: a point's height is
// its day's share of the highest day, which is ¥1.
function dailySpend(points: string, now: Date): Schemas["KeyDailySpend"][] {
  const today = Math.floor(now.getTime() / day) * day;
  const ys = points.split(" ").map((point) => Number(point.split(",")[1]));
  return ys.map((y, i) => ({
    date: new Date(today - (ys.length - 1 - i) * day).toISOString().slice(0, 10),
    amount: { amount: String(Math.round(((chartBottom - y) / (chartBottom - chartTop)) * 1e9)), currency: "CNY" },
  }));
}

// boardKeys puts the board's personal keys (API Keys, the personal space's list) in place of the mocked ones: the name,
// the start of the key, what it used of its monthly limit, its last 14 days, its two limits and when it was last used.
export async function boardKeys(state: MockState, board: Page, now: Date) {
  const rows = await board.locator(".p-keys .wv.w2 .qkeyt tbody tr").evaluateAll((trs) =>
    trs.map((tr) => ({
      name: tr.querySelector(".qkn > b")?.textContent ?? "",
      start: tr.querySelector(".qkn > .mut")?.textContent ?? "",
      used: tr.querySelector(".qkm .num > b")?.textContent ?? "",
      limit: tr.querySelector(".qkm .num > .mut")?.textContent ?? "",
      points: tr.querySelector("polyline")?.getAttribute("points") ?? "",
      models: tr.querySelector(".qlims > .qlim:first-child")?.textContent ?? "",
      ip: tr.querySelector(".qlims > .qlim:last-child")?.textContent ?? "",
      seen: (tr as HTMLTableRowElement).cells[4]?.textContent ?? "",
    })),
  );
  state.keys = rows.map((row, i) => {
    const limit = yuan(row.limit);
    const count = Number(row.models.match(/\d+/)?.[0] ?? 0);
    return aKey(rows.length - i, {
      name: row.name,
      prefix: "sk-ax-",
      last4: row.start.replace(/^sk-ax-|…$/g, ""),
      spend_limit: limit,
      limit_reset: "monthly",
      limit_remaining: { ...limit, amount: String(BigInt(limit.amount) - BigInt(yuan(row.used).amount)) },
      daily_spend: dailySpend(row.points, now),
      last_used_at: ago(row.seen, now),
      ...(count ? { models: Array.from({ length: count }, (_, n) => `vendor/model-${n + 1}`) } : {}),
      ...(row.ip.includes("已限制") ? { ip_allow: ["203.0.113.0/24"] } : {}),
    });
  });
}

// The board's notification rows, in its order, by the preference each email switch sets and the notice kind each 站内
// switch stands for (console notifications-data.ts).
const notificationRows = [
  ["low_balance", "low_balance"],
  ["top_up", "top_up"],
  ["factor_changed", "factor_changed"],
  ["spend_anomaly", "spend_anomaly"],
  ["new_location", "new_location"],
  ["key_leak", "key_leaked"],
  ["key_expiring", "key_expiring"],
] as const;

// boardNotifications puts the board's switches (通知: 邮件 and 站内 per row) in place of the mocked preferences.
export async function boardNotifications(state: MockState, board: Page) {
  const rows = await board
    .locator(".p-notify .qnt:not(.hd)")
    .evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll(".qsw")].map((sw) => sw.classList.contains("on"))),
    );
  if (rows.length !== notificationRows.length) throw new Error(`the board has ${rows.length} notification rows`);
  const preferences = { ...state.notifications, inbox_off: [] as string[] };
  notificationRows.forEach(([field, kind], i) => {
    const [email, inbox] = rows[i] as boolean[];
    preferences[field] = email;
    if (!inbox) preferences.inbox_off.push(kind);
  });
  state.notifications = preferences;
}

// boardSessions puts the board's signed-in devices (登录与安全) in place of the mocked ones, the current one first, and
// turns on the authenticator app the board's two-step switch shows on.
export async function boardSessions(state: MockState, board: Page, now: Date) {
  // Only the devices card's rows: the passkeys card below it uses the same row with a different second line.
  const devices = await board
    .locator(".p-security .qcard", { has: board.getByRole("heading", { name: "登录过的设备" }) })
    .locator(".qses")
    .evaluateAll((rows) =>
      rows.map((row) => ({
        client: row.querySelector("b")?.textContent ?? "",
        meta: row.querySelector("div > span")?.textContent ?? "",
        current: row.querySelector(".qtag") !== null,
      })),
    );
  state.sessions = devices.map(({ client, meta, current }, i) => {
    const [city = "", seen = ""] = meta.split("，");
    const at = ago(seen, now);
    return { id: `ses_${i + 1}`, current, client, location: { zh: city }, created_at: at, last_seen_at: at };
  });
  state.totpEnabled = await board
    .locator(".p-security .qsw")
    .first()
    .evaluate((sw) => sw.classList.contains("on"));
}

// boardProfile gives the account the board's email (个人资料); its name is the board's already (console-account-mock.ts).
export async function boardProfile(state: MockState, board: Page) {
  state.user.email = await board.locator('.p-profile .qin[data-k="mail"]').inputValue();
}

// The board opens its log on today's requests. Read even the columns hidden at this
// width, so narrowing the viewport changes presentation only.
export async function boardCalls(state: MockState, board: Page, now: Date) {
  const cells = await board
    .locator(".p-logs .wv.w2 .lgr")
    .evaluateAll((rows) => rows.map((row) => Array.from(row.children, (cell) => cell.textContent.trim())));
  if (!cells.length) throw new Error("the personal board log has no calls");
  const names = [...new Set(cells.map((row) => row[3]))];
  state.keys = names.map((name, i) => aKey(i + 1, { name }));
  const examples = state.calls;
  state.calls = cells.map(([time, status, model, key, , first, elapsed, tokens, cost], i) => {
    const example = examples[i % examples.length]!;
    const [input, output] = (tokens ?? "").replaceAll(",", "").split(" / ").map(Number);
    return {
      ...example,
      at: new Date(`${now.toISOString().slice(0, 10)}T${time}+08:00`).toISOString(),
      model: model!,
      key_id: state.keys[names.indexOf(key)]!.id,
      client_app: "",
      usage: { input: input!, output: output! },
      error_kind: status === "失败" ? "upstream_timeout" : "",
      attempt_count: status === "换过线路" ? 2 : 1,
      first_token_ms: Math.round((Number.parseFloat(first ?? "") || 0) * 1000),
      latency_ms: Math.round(Number.parseFloat(elapsed ?? "") * 1000),
      cache_hit: false,
      free: false,
      price: yuan(cost ?? ""),
    };
  });
}

// boardFailover turns failover on with the board's chosen first-token timeout (路由: 失败了怎么办).
export async function boardFailover(state: MockState, board: Page) {
  const chosen = await board.locator(".p-route .qcard.rows .qseg > button.on").filter({ visible: true }).textContent();
  state.failover = { fallbacks: true, timeout_seconds: Number(chosen?.match(/\d+/)?.[0]), version: 1 };
}

// Read the personal list before translating the board. The rule summaries describe the
// server's sort and overrides. IDs are local to the fixture and join the default to its row.
export async function boardRoutingPresets(state: MockState, board: Page) {
  const rows = await board.locator(".p-route .wv.w2 tbody tr").evaluateAll((rows) =>
    rows.map((tr) => ({
      name: tr.querySelector("b")!.textContent,
      detail: tr.querySelector(".mut")!.textContent,
      cells: Array.from((tr as HTMLTableRowElement).cells, (cell) => cell.textContent),
    })),
  );
  state.presets = rows.map(({ name, detail, cells }, i) => {
    const [slug] = detail.split(" · ");
    const summary = cells[2] ?? "";
    return aPreset(i + 1, {
      name,
      slug,
      scope: cells[1] === "平台" ? "platform" : "account",
      keys: Number(cells[3]),
      version: Number(cells[4]),
      rules: {
        default: {
          sort: summary.startsWith("延迟") ? "latency" : summary.startsWith("价格") ? "price" : "balanced",
          verified_only: summary.includes("已验证"),
        },
        rules: Array.from({ length: Number(summary.match(/另有 (\d+) 条/)?.[1] ?? 0) }, (_, n) => ({
          model: `vendor/model-${n + 1}`,
        })),
      },
    });
  });
  const selected = state.presets[rows.findIndex((row) => row.detail.includes("新 key 默认"))];
  state.routingDefault = { version: 0, new_keys_preset_id: selected?.id };
}

// boardProviderKeys puts the board's vendors (自带 Key, the personal space's list) in place of the mocked provider keys, a
// key named after each, in the board's order.
export async function boardProviderKeys(state: MockState, board: Page) {
  const names = await board
    .locator(".p-byok .wv .qcard.rows:first-child .qrl > b")
    .filter({ visible: true })
    .allTextContents();
  state.providerKeys = names.map((name, i) => ({
    id: `00000000-0000-4000-9100-${String(i + 1).padStart(12, "0")}`,
    name,
    provider: "openai",
    hint: "Qx7d",
    status: "active",
    enabled: true,
    rejected: false,
    fallback: true,
    created_at: "2026-10-02T09:00:00Z",
  }));
}
