import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// What the icons' stylesheets and the sources promise, read from the files themselves (the ui package has no node
// types, so these checks live with the other file-reading ones): each icon's hover motion is written, icons move only
// on interaction, and every field with a magnifier draws it as the Glyph.
const web = join(import.meta.dirname, "..");
const components = join(web, "packages/ui/src/components");
const read = (path: string) => readFileSync(path, "utf8");
const css = (name: string) => read(join(components, name));

describe("hover motions", () => {
  // The icons added to the board on 2026-12-04, with the transform each applies to its moving parts on hover.
  const motions: [string, string][] = [
    ["subs", "rotate(calc(var(--icon-go) * 45deg))"],
    ["ticket", "rotate(calc(var(--icon-go) * -8deg))"],
    ["speak", "rotate(calc(var(--icon-go) * -8deg))"],
    ["plugin", "scale(calc(1 + var(--icon-go) * 0.2))"],
    ["mail", "translateY(calc(var(--icon-go) * 1px))"],
    ["report", "translateY(calc(var(--icon-go) * -1px))"],
    ["help", "rotate(calc(var(--icon-go) * -14deg))"],
  ];
  it.each(motions)("%s moves on hover", (name, transform) => {
    expect(read(join(components, "glyph.tsx"))).toContain(`  ${name}: [`);
    const rules = css("glyph.module.css").match(new RegExp(`\\.${name} \\[data-p~="a\\d"\\][^{]*\\{[^}]*\\}`, "g"));
    expect(rules?.join("\n")).toContain(transform);
  });
});

describe("icon motion", () => {
  // Icons move only on interaction: a keyframe animation would play on mount. Route's dashes run on a transition, and
  // the one spin is Icon's, for a refresh that is under way.
  it.each(["glyph.module.css", "pref-icons.module.css"])("%s has no animation", (file) => {
    expect(css(file)).not.toMatch(/animation|@keyframes/);
  });

  it("keeps Icon's only animation to the spin", () => {
    const sheet = css("icon.module.css");
    expect([...sheet.matchAll(/@keyframes\s+(\w+)/g)].map((m) => m[1])).toEqual(["spin"]);
    expect([...sheet.matchAll(/animation:\s*(\w+)/g)].map((m) => m[1])).toEqual(["spin"]);
  });

  it("times every hover transition on the water curve, except the route's dash", () => {
    const times = [...css("glyph.module.css").matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1] as string);
    expect(times.length).toBeGreaterThan(0);
    for (const time of times) {
      if (time.includes("stroke-dashoffset")) continue;
      expect(time).toMatch(/var\(--d-base\) var\(--ease-in-water\)$/);
    }
  });
});

// A field added later is held to the same rule: the plain Icon never moves, the Glyph does when its field sets
// --icon-hover.
describe("search fields", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.name === "node_modules") return [];
      return entry.isDirectory() ? files(path) : [path];
    });
  const sources = ["packages/ui/src", "console/src", "admin/src", "site/src"]
    .flatMap((dir) => files(join(web, dir)))
    .filter((path) => path.endsWith(".tsx") && !/\.test\./.test(path));

  it("never draw the magnifier as the plain Icon", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.filter((path) => /<Icon\s+name="search"/.test(read(path)))).toEqual([]);
  });

  it.each([
    ["language-list.module.css", ".search:hover"],
    ["table-toolbar.module.css", ".search:hover"],
    ["command-palette.module.css", ".field:hover"],
  ])("%s lets the hovered field move its magnifier", (file, selector) => {
    const block = css(file).match(new RegExp(`${selector.replace(".", "\\.")} \\{[^}]*\\}`));
    expect(block?.[0]).toContain("--icon-hover: 1");
  });
});
