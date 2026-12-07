// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentState } from "./approval-agent";
import { renderInDom } from "./test-dom";

type Credential = AdminSchemas["OperationsCredential"];

const api = vi.hoisted(() => ({
  GET: vi.fn(),
  answer: {} as { hang?: boolean; fail?: boolean; data?: unknown[]; next?: string },
}));

vi.mock("@axiom/api", async (original) => (await import("./test-dom")).withAdminApi(original, api));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: React.ReactNode }) => <a href="#top">{children}</a>,
}));

beforeEach(() => {
  api.answer = {};
  api.GET.mockImplementation(() => {
    const { hang, fail, data, next } = api.answer;
    if (hang) return new Promise(() => {});
    return Promise.resolve(
      fail
        ? { error: { error: { code: "internal", message: "x" } }, response: new Response(null, { status: 500 }) }
        : { data: { data, next_cursor: next }, response: new Response() },
    );
  });
});

afterEach(() => vi.useRealTimers());

const credential = (over: Partial<Credential> = {}): Credential => ({
  id: "c",
  name: "n",
  permissions: [],
  platform: true,
  proposer_vendors: [],
  created_at: "2026-11-01T00:00:00Z",
  expires_at: "2099-01-01T00:00:00Z",
  token_last4: "abcd",
  ...over,
});

async function text() {
  vi.useFakeTimers({ now: new Date("2026-12-04T10:00:00Z") });
  const view = await renderInDom(<AgentState />);
  // Past the retries a failed read goes through, and the loading look's own moments.
  for (let i = 0; i < 20; i++) await act(async () => vi.advanceTimersByTimeAsync(2000));
  const out = view.container.textContent;
  await view.unmount();
  return out;
}

// What the credentials say, and nothing more than they say: never "stopped" for what has not been read.
it.each([
  ["while it is read, a placeholder", { hang: true }, "0000000000"],
  ["when it cannot be read", { fail: true }, "The operations agent's state could not be read"],
  ["with no credential", { data: [] }, "The operations agent has no credential it can use"],
  ["with only a revoked one", { data: [credential({ revoked_at: "2026-11-02T00:00:00Z" })] }, "has no credential"],
  ["with one never used", { data: [credential()] }, "Operations agent, no request yet"],
  [
    "with one used",
    { data: [credential({ last_used_at: "2026-12-04T09:58:00Z" })] },
    "Operations agent running, last request 2 min ago",
  ],
  ["with more credentials than were read", { data: [credential()], next: "c2" }, "Operations agent credentials"],
])("says %#", async (_, answer, want) => {
  api.answer = answer;
  const out = await text();
  expect(out).toContain(want);
  if ("hang" in answer) expect(out).not.toContain("gent");
});
