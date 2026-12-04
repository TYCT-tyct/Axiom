// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { type Recent, useRecentChanges } from "./setting-recent";
import { renderInDom } from "./test-dom";

const audit = vi.fn();
vi.mock("@axiom/api", async (importOriginal) =>
  (await import("./test-dom")).withAdminApi(importOriginal, { GET: (...args: unknown[]) => audit(...args) }),
);
vi.mock("@axiom/app", async (importOriginal) =>
  (await import("./test-dom")).signedIn(importOriginal, ["sites.manage"]),
);

// Two sites' price envelopes, each changed in the log under its site's UUID: the other site's changes are newer.
const siteA = "site_0000000000000000000000000g";
const siteB = "site_0000000000000000000000000h";
const uuidA = "00000000-0000-0000-0000-000000000010";
const uuidB = "00000000-0000-0000-0000-000000000011";
const entry = (id: string, target: string, at: string) => ({ id, action: "price_envelope.set", target_id: target, at });
const log = [
  entry("b3", uuidB, "2026-12-03T10:00:00Z"),
  entry("b2", uuidB, "2026-12-02T10:00:00Z"),
  entry("b1", uuidB, "2026-12-01T10:00:00Z"),
  entry("a1", uuidA, "2026-11-20T10:00:00Z"),
];

// The log answers by its exact filters, newest first, at most `limit`.
audit.mockImplementation((_path: string, init: { params: { query: Record<string, string | number | undefined> } }) => {
  const { action, target_id, limit } = init.params.query;
  const rows = log.filter((row) => row.action === action && (target_id === undefined || row.target_id === target_id));
  return Promise.resolve({ data: { data: rows.slice(0, Number(limit)) }, response: new Response() });
});

let seen: Recent | undefined;
function Probe({ site }: { site: string }) {
  seen = useRecentChanges("agent", site);
  return null;
}

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  seen = undefined;
});

async function recentOf(site: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = await renderInDom(
    <QueryClientProvider client={client}>
      <Probe site={site} />
    </QueryClientProvider>,
  );
  mounted.push(view.unmount);
  await vi.waitFor(() => expect(seen?.pending).toBe(false));
  await act(async () => {});
  return (seen as Recent).entries.filter((row) => row.action === "price_envelope.set").map((row) => row.id);
}

it("a site's price envelope changes are its own, whatever the other sites changed after", async () => {
  expect(await recentOf(siteA)).toEqual(["a1"]);
  expect(await recentOf(siteB)).toEqual(["b3", "b2", "b1"]);
});
