import type { Page } from "@playwright/test";
import { aKey, type MockState, type Schemas } from "./console-data.ts";
import { loading } from "./design/stage.ts";

// The AxApp boards' own demo data, read from the open board, and one adapter per API shape that turns the board's rows
// into the mocked console API's, so a design scene's lists hold what the board draws and compare whole
// (design-map.ts). Only design scenes use these: the other specs keep their own fixtures.

// yuan turns the board's "¥121.60" into the contract's nano-units: nine decimals, no float.
function yuan(text: string): Schemas["Money"] {
  const [whole = "0", fraction = ""] = text.replaceAll(/[^\d.]/g, "").split(".");
  return { amount: `${whole}${fraction.padEnd(9, "0")}`.replace(/^0+(?=\d)/, ""), currency: "CNY" };
}

// ago turns the board's 刚刚, 43 分钟前, 5 小时前, 昨天 or 32 天前 into an instant before the scene's now. A page draws its list while
// its clock still runs towards the scene's moment, up to `loading` before it (stage.ts), so the time is counted back
// from that start: 43 分钟前 stays 43 minutes.
function ago(text: string, now: Date): string {
  const [, count = "1", unit = text] = text.match(/^(\d+) (.+)$/) ?? [];
  const per = ({ 刚刚: 0, 昨天: 1440, 分钟前: 1, 小时前: 60, 天前: 1440 } as Record<string, number>)[unit];
  if (per === undefined) throw new Error(`the board's time "${text}" has no instant here`);
  return new Date(now.getTime() - loading - Number(count) * per * 60_000).toISOString();
}

const day = 86_400_000;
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
