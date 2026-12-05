import i18next from "i18next";
import { expect, it } from "vitest";
import en, { initial as initialEn } from "./en";
import { loadTranslatedPage, type WordGroup } from "./load-page";
import zh, { initial as initialZh } from "./zh";

// The approvals', models' and pricing words are not in the first screen's catalog: a route names the groups its page
// uses, and loadTranslatedPage returns the page only once they are in. These tests read the pages' own imports, so a
// page that starts to use a group its route does not name, or the first screen that starts to use one, fails here
// instead of showing a raw key.
const groups = ["approvals", "models", "pricing"] as const satisfies readonly WordGroup[];
const sources = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!../**/*.test.*", "!../locales/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const routeFiles = import.meta.glob<string>("../routes/*.ts", { query: "?raw", import: "default", eager: true });

type Tree = { [key: string]: string | Tree };

// The file an import specifier of `from` names, if it is one of the admin's own.
function resolve(from: string, specifier: string) {
  const base = new URL(specifier, `file://${from.replace(/^\.\./, "/src")}`).pathname.replace(/^\/src/, "..");
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((file) => file in sources);
}

// Every file a page or the first screen reaches. The first screen's graph follows static imports only: a dynamic one
// is another chunk, which names its own words.
function closure(entry: string, withDynamic: boolean) {
  const imports = withDynamic
    ? /(?:from\s+|import\()\s*"(\.[^"]+)"/g
    : /(?:^|\n)\s*(?:import|export)[^"';]*?from\s+"(\.[^"]+)"|(?:^|\n)import\s+"(\.[^"]+)"/g;
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    for (const [, first, second] of (sources[file] as string).matchAll(imports)) {
      const target = resolve(file, (first ?? second) as string);
      if (target) {
        walk(target);
      }
    }
  };
  walk(entry);
  return seen;
}

const at = (tree: Tree, key: string) =>
  key
    .split(".")
    .reduce<Tree | string | undefined>((node, part) => (typeof node === "object" ? node[part] : undefined), tree);
const hasKey = (tree: Tree, key: string) => at(tree, key) !== undefined || at(tree, `${key}_other`) !== undefined;

// The message keys of the groups a file names: every string that starts with one and is a key, or the start of keys
// (a template that ends in `${...}`), of the complete catalog. Plural keys are named without their suffix.
function keysOf(file: string) {
  const keys = new Set<string>();
  for (const [, key] of (sources[file] as string).matchAll(/["'`]((?:approvals|models|pricing)\.[\w.]+)/g)) {
    const name = (key as string).replace(/\.$/, "");
    if (hasKey(zh as Tree, name)) {
      keys.add(name);
    }
  }
  return keys;
}

const groupsOf = (files: Iterable<string>) =>
  new Set([...files].flatMap((file) => [...keysOf(file)].map((key) => key.split(".")[0] as WordGroup)));

// The pages the routes load, with the groups each route names; a page loaded without loadTranslatedPage is a sign-in page.
const routes = Object.values(routeFiles).flatMap((source) =>
  [...source.matchAll(/(loadTranslatedPage\(\s*)?import\("(\.\.\/[\w/-]+)"\)(?:,\s*\[([^\]]*)\])?/g)].map(
    ([, wrapped, page, words]) => ({
      page: page as string,
      wrapped: Boolean(wrapped),
      words: [...(words ?? "").matchAll(/"(\w+)"/g)].map(([, word]) => word as WordGroup),
    }),
  ),
);

it("finds the routes' pages and the words they name", () => {
  expect(routes.length).toBeGreaterThan(25);
  expect(routes.filter((route) => !route.wrapped).map((route) => route.page)).toEqual([
    "../auth/sign-in",
    "../auth/mfa",
    "../auth/enroll",
  ]);
  expect(routes.find((route) => route.page === "../pages/approval")?.words).toEqual(["approvals", "models", "pricing"]);
});

it.each(routes)("names every group the $page page uses, and has them in before it renders", async ({ page, words }) => {
  const file = resolve("../routes/x.ts", page) as string;
  const used = groupsOf(closure(file, true));
  expect([...used].filter((group) => !words.includes(group))).toEqual([]);

  // Each page starts from the first screen's catalog, as it does after a fresh load.
  await i18next.init({ lng: "en", defaultNS: "admin", resources: {} });
  for (const [language, initial] of [
    ["en", initialEn],
    ["zh", initialZh],
  ] as const) {
    i18next.removeResourceBundle(language, "admin");
    i18next.addResourceBundle(language, "admin", structuredClone(initial));
  }
  expect(i18next.getResourceBundle("en", "admin")).not.toHaveProperty("approvals");
  await loadTranslatedPage(Promise.resolve({}), words);
  const keys = [...closure(file, true)].flatMap((name) => [...keysOf(name)]);
  for (const language of ["en", "zh"] as const) {
    const catalog = i18next.getResourceBundle(language, "admin") as Tree;
    expect(
      keys.filter((key) => !hasKey(catalog, key)),
      language,
    ).toEqual([]);
  }
});

it("keeps every group out of the first screen, which is the catalog the page starts from", () => {
  for (const catalog of [initialEn, initialZh]) {
    for (const group of groups) {
      expect(group in catalog).toBe(false);
    }
  }
  expect([...groupsOf(closure("../main.tsx", false))]).toEqual([]);
  expect([...groupsOf(closure("../palette-host.tsx", true))]).toEqual([]);
  expect(Object.keys(zh)).toEqual(expect.arrayContaining([...groups]));
  expect(Object.keys(en)).toEqual(expect.arrayContaining([...groups]));
});
