import { expect, it } from "vitest";
import enWords from "./locales/en/setting-presets";
import zhWords from "./locales/zh/setting-presets";
import { latest, operationAudit, pageWrites, sourcesOf, uuidOf } from "./setting-recent";
import { settingsRegistry } from "./settings-registry";

const at = (id: string, time: string) => ({ id, at: time });
const site = "site_01h455vb4pex5vsknk084sn02q";

it("takes the newest of all the lists, newest first", () => {
  const got = latest([
    [at("a", "2026-12-01T10:00:00Z"), at("b", "2026-11-01T10:00:00Z")],
    [at("c", "2026-12-03T10:00:00Z"), at("d", "2026-10-01T10:00:00Z")],
    [at("e", "2026-12-02T10:00:00Z")],
  ]);
  expect(got.map((entry) => entry.id)).toEqual(["c", "e", "a"]);
});

// A write that a page has and its column does not ask the log for would leave "nobody changed it" standing over it.
it("lists for each page every write of its registered settings", () => {
  for (const entry of Object.values(settingsRegistry)) {
    expect(pageWrites[entry.page]).toContain(entry.operation);
  }
});

it.each([
  { page: "signin", action: "site_oauth_provider.set" },
  { page: "site", action: "site_logo.update" },
  { page: "registration", action: "registration_code.create" },
  { page: "payments", action: "merchant.disable" },
  { page: "agent", action: "operations_credential.rotate" },
  { page: "alerts", action: "alert_channel.rotate_secret" },
] as const)("$page asks for $action, which a dialog of its own writes", ({ page, action }) => {
  expect(sourcesOf(page, site).map((source) => source.action)).toContain(action);
});

it("has the words of every action it asks for, in both languages", () => {
  const actions = new Set(Object.values(operationAudit).flatMap((sources) => sources.map((source) => source.action)));
  for (const action of actions) {
    expect(Object.keys(zhWords.rail.events)).toContain(action);
    expect(Object.keys(enWords.rail.events)).toContain(action);
  }
});

it("asks for a site's actions only where the page has a site", () => {
  expect(sourcesOf("session", undefined)).toEqual([]);
  expect(sourcesOf("session", site)).toHaveLength(2);
  expect(sourcesOf("mail", undefined)).toHaveLength(1);
});

// The log names the price envelope's object by the site's UUID, not by its TypeID.
it.each([
  { id: "site_0000000000000000000000000g", uuid: "00000000-0000-0000-0000-000000000010" },
  { id: "site_7zzzzzzzzzzzzzzzzzzzzzzzzz", uuid: "ffffffff-ffff-ffff-ffff-ffffffffffff" },
  { id: site, uuid: "01890a5d-ac96-774b-bcce-b302099a8057" },
  { id: "site_80000000000000000000000000", uuid: undefined },
  { id: "site_short", uuid: undefined },
])("reads $id as $uuid", ({ id, uuid }) => {
  expect(uuidOf(id)).toBe(uuid);
});
