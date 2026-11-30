// @vitest-environment jsdom
import type { PaletteSection } from "@axiom/ui";
import { beforeEach, expect, it, vi } from "vitest";
import { type PalettePage, usePaletteSections } from "./shell-palette";
import { answer, render, setUpBoardPages } from "./testing";

const api = vi.hoisted(() => ({ denied: [] as string[], navigated: [] as unknown[] }));

vi.mock("@axiom/api", async (importOriginal) => {
  const { mockClient } = await import("./testing");
  const key = { id: "key_1", name: "production", prefix: "sk-ax-v1-", last4: "9f3a" };
  return mockClient(importOriginal, {
    GET: (path: string) =>
      path === "/api/console/v1/keys" ? answer(200, { data: [key], next_cursor: null }) : answer(503, "unavailable"),
  });
});

vi.mock("@axiom/app", async (importOriginal) =>
  (await import("./testing")).sessionWith(importOriginal, (permission) => !api.denied.includes(permission)),
);

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => (options: unknown) => api.navigated.push(options),
}));

setUpBoardPages();

beforeEach(() => {
  api.denied = [];
  api.navigated = [];
});

const pages: PalettePage[] = [
  { to: "/", label: "Overview", icon: "overview" },
  { to: "/keys", label: "API keys", icon: "keys", permission: "api_keys.view" },
  { to: "/balance", label: "Balance", icon: "wallet", permission: "balance.view" },
];

async function sections(open: boolean) {
  let found: PaletteSection[] = [];
  const Probe = () => {
    found = usePaletteSections(pages, undefined, () => {}, open);
    return null;
  };
  await render(<Probe />);
  return found;
}

const labels = (section: PaletteSection | undefined) => section?.items.map((item) => item.label);

// The palette lists the pages the session may open and no others, finds the account's keys by name once it is open, and
// takes a key to the keys page narrowed to its name.
it("lists the pages the session may open", async () => {
  api.denied = ["balance.view"];
  const [, actions, pagesSection] = await sections(false);
  expect(labels(pagesSection)).toEqual(["Overview", "API keys"]);
  expect(actions?.items.map((item) => item.key)).not.toContain("top-up");
});

it.each([
  { name: "closed", open: false, denied: [], found: [] },
  { name: "open", open: true, denied: [], found: ["production"] },
  { name: "open without the permission", open: true, denied: ["api_keys.view"], found: [] },
])("finds keys by name when $name", async ({ open, denied, found }) => {
  api.denied = denied;
  const [, , , keys] = await sections(open);
  expect(labels(keys)).toEqual(found);
});

it("takes a key to the keys page narrowed to its name", async () => {
  const [, , , keys] = await sections(true);
  keys?.items[0]?.onSelect();
  expect(api.navigated).toEqual([{ to: "/keys", search: { name: "production" } }]);
  expect(keys?.items[0]?.keywords).toBe("sk-ax-v1-9f3a");
});
