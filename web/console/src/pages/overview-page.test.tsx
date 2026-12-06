// @vitest-environment jsdom
import type { Schemas } from "@axiom/api";
import { act, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { answer, press, render, setUpPages } from "../testing";
import Overview from "./overview";

// The overview rendered against a mocked console: the live bar, the first-token card, the forecast, the year card, the
// recent list and the key strip all get their data from the calls below.
const money = (amount: string) => ({ amount, currency: "USD" });
const now = Date.now();
const day = (offset: number) => new Date(Math.floor(now / 86_400_000) * 86_400_000 - offset * 86_400_000).toISOString();

const call = (id: string, over: Partial<Schemas["Call"]>) =>
  ({
    id,
    at: new Date(now - 60_000).toISOString(),
    key_id: "key_1",
    model: "m/a",
    error_kind: "",
    finish_reason: "stop",
    attempt_count: 1,
    price: money("5000000"),
    ...over,
  }) as Schemas["Call"];

const calls = [call("c1", {}), call("c2", { attempt_count: 2 }), call("c3", { error_kind: "upstream" })];

function statistics(query: Record<string, string | boolean | undefined>) {
  const bucket = (at: string) => ({
    at,
    metrics: { requests: "10", successes: "9", spend: money("1000000000") },
  });
  const hours = Array.from({ length: 6 }, (_, i) =>
    bucket(new Date(Math.floor(now / 3_600_000) * 3_600_000 - i * 3_600_000).toISOString()),
  );
  const days = [1, 2, 3].map((offset) => bucket(day(offset)));
  return {
    backfill_complete: true,
    first_token_median_ms: query.first_token ? 820 : undefined,
    buckets: query.granularity === "hour" ? hours : days,
    totals: [{ requests: "1000", successes: "998", spend: money("9000000000") }],
  };
}

vi.mock("@axiom/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@axiom/api")>();
  return {
    ...actual,
    consoleApi: {
      ...actual.consoleApi,
      GET: vi.fn((path: string, options?: { params?: { query?: Record<string, string | boolean | undefined> } }) => {
        const query = options?.params?.query ?? {};
        switch (path) {
          case "/api/console/v1/balance":
            return answer(200, {
              balance: money("0"),
              reserved: money("0"),
              floor: money("0"),
              available: money("123000000000"),
              spent_this_month: money("9000000000"),
            });
          case "/api/console/v1/site":
            return answer(200, { currency: "USD", api_base_url: "https://api.example" });
          case "/api/console/v1/keys":
            return answer(200, {
              data: [
                {
                  id: "key_1",
                  name: "production",
                  prefix: "sk-",
                  last4: "1234",
                  workspace_id: "ws_1",
                  created_at: "2026-01-01T00:00:00Z",
                  disabled: false,
                  spend_limit: money("500000000000"),
                  limit_remaining: money("70000000000"),
                },
              ],
            });
          case "/api/console/v1/calls/aggregate":
            return answer(200, {
              data: [1, 2, 3].map((offset) => ({
                bucket: day(offset).slice(0, 10),
                calls: "10",
                price: money("1000000000"),
              })),
            });
          case "/api/console/v1/usage/statistics":
            return answer(200, statistics(query));
          case "/api/console/v1/calls":
            return answer(200, {
              data: query.status === "error" ? [calls[2]] : calls,
              status_filter: query.status,
              next_cursor: null,
            });
          case "/api/console/v1/announcements":
            return answer(200, { data: [] });
          default:
            return Promise.reject(new Error(`unexpected GET ${path}`));
        }
      }),
    },
  };
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => () => Promise.resolve(),
  Link: (props: { children: ReactNode }) => props.children,
}));
vi.mock("../board", () => ({ useTabletUp: () => true }));
vi.mock("@axiom/app", async (importOriginal) => (await import("../testing")).everyPermission(importOriginal));

setUpPages();

// A flat year is 364 plain squares; the three faces of each tower exist only once the user asks for the 3D view.
it("draws the year's towers' faces only after the switch to 3D", async () => {
  const { container } = await render(<Overview />);
  const faces = () => container.querySelectorAll(".yrsv g[data-i] polygon").length;
  expect(container.querySelectorAll(".yrsv g[data-i] rect")).toHaveLength(364);
  expect(faces()).toBe(0);
  await press(container, /^(立体|3D)$/);
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  expect(faces()).toBe(364 * 3);
});

it("draws the live bar, the first-token card, the forecast, the year card and the recent requests", async () => {
  const { container } = await render(<Overview />);
  const text = container.textContent ?? "";
  // live bar: 3 calls in the hour, one failed, one moved to another route
  expect(text).toContain("overview.liveFailed");
  expect(container.querySelectorAll(".qlvbars i")).toHaveLength(24);
  expect(container.querySelector(".qlvbars i.now")).not.toBeNull();
  // the first-token card and its success rate
  expect(text).toContain("overview.ttftValue");
  expect(text).toContain("overview.successRate");
  // the strip of the key near its limit
  expect(text).toContain("overview.keyAlertTitle");
  // the year card: 52 weeks of 7 days, and the day a pointer finds
  expect(container.querySelectorAll(".yrsv g[data-i]")).toHaveLength(364);
  // the recent requests, newest calls of any status with the failed one marked
  const rows = [...container.querySelectorAll(".qrq:not(.qrqh)")];
  expect(rows).toHaveLength(3);
  expect(rows.map((row) => row.querySelector(".qsd")?.className)).toEqual(["qsd ok", "qsd retry", "qsd fail"]);
});
