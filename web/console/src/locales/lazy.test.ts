import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";
import { core as coreEn } from "./core-en";
import { core as coreZh } from "./core-zh";
import { initial as fullEn } from "./en";
import { initial as fullZh } from "./zh";

const { "./lazy/register.ts": _register, ...pageModules } = import.meta.glob<unknown>([
  "./lazy/*.ts",
  "!./lazy/*.test.ts",
]);
const modules = Object.entries(pageModules);
const sources = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "!../locales/**"], {
  eager: true,
  query: "?raw",
  import: "default",
});

function flatten(value: unknown, prefix: string, out: string[] = []) {
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) flatten(child, prefix ? `${prefix}.${key}` : key, out);
  } else {
    out.push(prefix);
  }
  return out;
}

// the top-level groups each page module adds, found by importing them one at a time
const groupsOf = new Map<string, string[]>();

beforeAll(async () => {
  await i18next.init({
    lng: "zh",
    resources: { zh: { console: structuredClone(coreZh) }, en: { console: structuredClone(coreEn) } },
    defaultNS: "console",
    initAsync: false,
  });
  for (const [path, load] of modules) {
    const before = new Set(Object.keys(i18next.getResourceBundle("zh", "console")));
    await load();
    groupsOf.set(
      path.slice("./lazy/".length, -".ts".length),
      Object.keys(i18next.getResourceBundle("zh", "console")).filter((group) => !before.has(group)),
    );
  }
});

describe("the console's messages", () => {
  it("are the first screen's plus the page modules', in both languages", () => {
    expect(i18next.getResourceBundle("zh", "console")).toEqual(fullZh);
    expect(i18next.getResourceBundle("en", "console")).toEqual(fullEn);
  });

  it("are added by one page module each", () => {
    const groups = [...groupsOf.values()].flat();
    expect(new Set(groups).size).toBe(groups.length);
  });

  // A module that shows a page's message but does not import the page's module shows the key, on every route that
  // reaches it without the page. The scan reads the literals that spell a key of a page's group.
  it("are imported by every module that spells one of their keys", () => {
    const missing: string[] = [];
    for (const [file, text] of Object.entries(sources)) {
      for (const [name, groups] of groupsOf) {
        const imported = new RegExp(`import\\s+["'][./]*/locales/lazy/${name}["']`).test(text);
        const spelled = groups.some((group) => {
          const keys = flatten(fullZh[group as keyof typeof fullZh], group);
          return [...text.matchAll(new RegExp(`["'\`]${group}\\.([A-Za-z0-9_.]*)`, "g"))].some(([, rest = ""]) =>
            keys.some((key) => key.startsWith(`${group}.${rest}`)),
          );
        });
        if (spelled && !imported) missing.push(`${file} spells a key of ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
