import type { Page } from "@playwright/test";
import { aKey, type MockState, type Schemas } from "./console-data.ts";

// AxApp's usage component keeps one cell per model/key pair. The two arrays end
// on the scene's day and carry whole cents and request counts, oldest first.
type BoardUsage = {
  m: { n: string; t: number; x: number[] }[];
  k: { n: string }[];
  cells: [number, number, number[], number[]][];
};

export async function boardUsage(state: MockState, board: Page, now: Date) {
  const usage = await board.locator('.usv[data-v="2"]').evaluate((el) => (el as HTMLElement & { __U: BoardUsage }).__U);
  state.keys = usage.k.map(({ n }, i) => aKey(i + 1, { name: n }));
  const calls: Schemas["Call"][] = [];
  const example = state.calls[0];
  if (!example) throw new Error("the usage scene needs a populated account");
  const day = 86_400_000;
  const today = Math.floor(now.getTime() / day) * day;
  let monthSpend = 0n;
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  for (const [model, key, cents, requests] of usage.cells) {
    const m = usage.m[model]!;
    const keyId = state.keys[key]!.id;
    const tokens = m.x.map((share) => Math.round(m.t * share));
    for (const [index, count] of requests.entries()) {
      if (!count) continue;
      const at = today - (requests.length - 1 - index) * day;
      const spend = (cents[index] ?? 0) * 10_000_000;
      if (at >= start) monthSpend += BigInt(spend);
      for (let n = 0; n < count; n++) {
        const amount = Math.floor(spend / count) + Number(n < spend % count);
        calls.push({
          ...example,
          id: `00000000-0000-4000-8000-${String(calls.length + 1).padStart(12, "0")}`,
          at: new Date(at + n * 1000).toISOString(),
          model: m.n,
          key_id: keyId,
          price: { currency: "CNY", amount: String(amount) },
          usage: { input: tokens[0]!, output: tokens[1]!, cache_read: tokens[2]!, cache_write: tokens[3]! },
        });
      }
    }
  }
  state.calls = calls.sort((a, b) => b.at.localeCompare(a.at));
  state.balance.spent_this_month = { currency: "CNY", amount: String(monthSpend) };
}
