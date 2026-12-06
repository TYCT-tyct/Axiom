// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import settingsMessages from "./locales/settings";
import { PresetCard } from "./setting-preset-card";
import { NumberSetting } from "./setting-rows";
import { useSettingDrafts } from "./settings-drafts";
import { SettingsLayout } from "./settings-layout";
import { i18n, renderInDom, typeInto } from "./test-dom";

const audit = vi.fn();
vi.mock("@axiom/api", async (importOriginal) =>
  (await import("./test-dom")).withAdminApi(importOriginal, { GET: (...args: unknown[]) => audit(...args) }),
);
vi.mock("@axiom/app", async (importOriginal) =>
  (await import("./test-dom")).signedIn(importOriginal, ["sites.manage"]),
);

beforeAll(() => {
  i18n.addResourceBundle("en", "admin", settingsMessages.en, true, true);
});

const entry = (id: string, action: string, at: string) => ({ id, action, actor_kind: "user", at });
const answers = (data: unknown[]) => Promise.resolve({ data: { data }, response: new Response() });
const refuses = (status: number) => Promise.resolve({ error: {}, response: new Response(null, { status }) });

const stored = { "gateway.outputTokens": "2048", "gateway.overshoot": "30" };
const defaults = { "gateway.outputTokens": "4096", "gateway.overshoot": "30" };

function Page({ given, saved }: { given: Partial<Record<keyof typeof stored, string>>; saved: typeof stored }) {
  const drafts = useSettingDrafts<keyof typeof stored>({
    scope: "settings:test",
    saved,
    check: (_, value) => /^\d+$/.test(String(value)),
    writes: { setSegmentSettings: vi.fn() },
  });
  return (
    <SettingsLayout drafts={drafts} page="gateway">
      <PresetCard id="gatewayHold" drafts={drafts} scope="platform" title="Reserve" defaults={given}>
        <NumberSetting drafts={drafts} setting="gateway.outputTokens" unit="tokens" />
        <NumberSetting drafts={drafts} setting="gateway.overshoot" unit="s" />
      </PresetCard>
    </SettingsLayout>
  );
}

// A group whose sentence is true of what the code does (the account limits), beside the gateway's, which has none.
const held = { "limits.maxKeys": "100", "limits.perHour": "10", "limits.maxWorkspaces": "5" };

function LimitsPage() {
  const drafts = useSettingDrafts<keyof typeof held>({
    scope: "settings:test-limits",
    saved: held,
    check: (_, value) => /^\d+$/.test(String(value)),
    writes: {
      updateSiteKeyLimits: vi.fn(),
      updateSiteWorkspaceLimit: vi.fn(),
    },
  });
  return (
    <SettingsLayout drafts={drafts} page="limits">
      <PresetCard id="accountLimits" drafts={drafts} scope="site" title="Limits" defaults={{}}>
        <NumberSetting drafts={drafts} setting="limits.maxKeys" unit="n" />
        <NumberSetting drafts={drafts} setting="limits.perHour" unit="n" />
        <NumberSetting drafts={drafts} setting="limits.maxWorkspaces" unit="n" />
      </PresetCard>
    </SettingsLayout>
  );
}

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  audit.mockReset();
});

async function open(given: Partial<Record<keyof typeof stored, string>>, saved = stored, limits = false) {
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => (limits ? <LimitsPage /> : <Page given={given} saved={saved} />),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  // A failed read is not tried again here, so that the failure shows at once.
  const view = await renderInDom(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  mounted.push(view.unmount);
  await vi.waitFor(() => expect(document.querySelector("[role=radio]")).not.toBeNull());
}

const levelRadio = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((button) => button.textContent === name);
const choose = (name: string) =>
  act(async () => {
    (levelRadio(name) as HTMLButtonElement).click();
  });
const numbers = () => [...document.querySelectorAll<HTMLInputElement>("input:not([type=radio])")].map((i) => i.value);
const text = () => document.body.textContent ?? "";

it("a level fills the rows as drafts, which the column follows", async () => {
  audit.mockImplementation(() => answers([]));
  await open(defaults);
  expect(numbers()).toEqual(["2048", "30"]);
  await choose("Loose");
  expect(numbers()).toEqual(["16384", "60"]);
  expect(text()).toContain("2 changes not submitted");
  expect(text()).toContain("2048");
  await choose("Recommended");
  expect(numbers()).toEqual(["4096", "30"]);
  // 30 is what is saved, so only one row is a change
  expect(text()).toContain("1 change not submitted");
});

// A value that is not a number is never read into the sentence, and a wrong row is said in the column.
it("says so where a row is wrong, rather than read a value that is not one", async () => {
  audit.mockImplementation(() => answers([]));
  await open({}, stored, true);
  await choose("Loose");
  expect(text()).toContain("Each account may have 500 keys and create 50 an hour");
  await typeInto(document.querySelector("input:not([type=radio])") as HTMLInputElement, "abc");
  expect(text()).toContain("One of the values is not right");
  expect(text()).not.toContain("have abc keys");
  expect(text()).toContain("1 value is not valid; fix it to submit");
});

// The reserve and the quality checks are shown by their values and labels: nothing is said of what they do.
it("a group that no short sentence is true of says nothing under its levels", async () => {
  audit.mockImplementation(() => answers([]));
  await open(defaults);
  await typeInto(document.querySelector("input:not([type=radio])") as HTMLInputElement, "abc");
  expect(text()).not.toContain("One of the values is not right");
  expect(text()).not.toContain("freezes");
  expect(text()).toContain("1 value is not valid; fix it to submit");
});

// 严格 is left out where the API's own default is stricter than it; rows that equal it are then Custom, in the control too.
it("rows that equal a level that is not offered stand at Custom", async () => {
  audit.mockImplementation(() => answers([]));
  await open(
    { "gateway.outputTokens": "500", "gateway.overshoot": "2" },
    { "gateway.outputTokens": "1024", "gateway.overshoot": "10" },
  );
  expect(levelRadio("Strict")).toBeUndefined();
  expect(levelRadio("Custom")?.getAttribute("aria-checked")).toBe("true");
  expect(levelRadio("Loose")?.getAttribute("aria-checked")).toBe("false");
});

it("a group the API gives no default for has no Recommended", async () => {
  audit.mockImplementation(() => answers([]));
  await open({});
  expect(levelRadio("Recommended")).toBeUndefined();
  expect([levelRadio("Loose"), levelRadio("Strict"), levelRadio("Custom")].every(Boolean)).toBe(true);
});

it("a row that differs from Recommended says so while the group is at Custom, and takes it back", async () => {
  audit.mockImplementation(() => answers([]));
  await open(defaults);
  // what is saved (2048) is no level
  expect(text()).toContain("Recommended 4096 tokens");
  expect(text()).not.toContain("Recommended 30");
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent === "Use recommended");
  await act(async () => button?.click());
  expect(numbers()).toEqual(["4096", "30"]);
  expect(text()).not.toContain("Use recommended");
});

// The column's 最近的修改 never says nobody changed anything of a read that has not arrived or has failed.
it.each([
  {
    name: "still on its way",
    reply: () => new Promise(() => {}),
    says: [],
    never: ["Nobody changed it", "could not be read"],
  },
  { name: "failed", reply: () => refuses(400), says: ["could not be read"], never: ["Nobody changed it"] },
  {
    name: "refused",
    reply: () => refuses(403),
    says: ["You may not read the audit log"],
    never: ["Nobody changed it"],
  },
  { name: "empty", reply: () => answers([]), says: ["Nobody changed it in 30 days"], never: ["could not be read"] },
  {
    name: "answered",
    reply: () => answers([entry("1", "segment_settings.update", "2026-12-01T10:00:00Z")]),
    says: ["segment settings"],
    never: ["Nobody changed it"],
  },
])("recent changes $name", async ({ reply, says, never }) => {
  audit.mockImplementation(reply);
  await open(defaults);
  await vi.waitFor(() => expect(audit).toHaveBeenCalled());
  await act(async () => new Promise((done) => setTimeout(done, 400)));
  for (const word of says) expect(text()).toContain(word);
  for (const word of never) expect(text()).not.toContain(word);
});

it("asks for the page's actions only, a month back", async () => {
  audit.mockImplementation(() => answers([]));
  await open(defaults);
  await vi.waitFor(() => expect(audit).toHaveBeenCalledTimes(3));
  const asked = audit.mock.calls.map(([, init]) => init.params.query);
  expect(asked.map((query) => query.action).sort()).toEqual([
    "probe_settings.update",
    "retention.update",
    "segment_settings.update",
  ]);
  expect(asked.every((query) => query.site_id === undefined && query.limit === 3)).toBe(true);
});
