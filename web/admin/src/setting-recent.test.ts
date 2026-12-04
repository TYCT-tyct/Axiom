import { expect, it } from "vitest";
import { latest, pageSources, sourcesOf } from "./setting-recent";
import { settingsRegistry } from "./settings-registry";

const at = (id: string, time: string) => ({ id, at: time });

it("takes the newest of all the lists, newest first", () => {
  const got = latest([
    [at("a", "2026-12-01T10:00:00Z"), at("b", "2026-11-01T10:00:00Z")],
    [at("c", "2026-12-03T10:00:00Z"), at("d", "2026-10-01T10:00:00Z")],
    [at("e", "2026-12-02T10:00:00Z")],
  ]);
  expect(got.map((entry) => entry.id)).toEqual(["c", "e", "a"]);
});

it("has the actions of every settings page, and asks for a site's only where the page has one", () => {
  const pages = new Set(Object.values(settingsRegistry).map((entry) => entry.page));
  for (const page of pages) expect(pageSources[page].length).toBeGreaterThan(0);
  expect(sourcesOf("session", undefined)).toEqual([]);
  expect(sourcesOf("session", "site_01jbz3x0000000000000000000")).toHaveLength(2);
  expect(sourcesOf("mail", undefined)).toHaveLength(1);
});
