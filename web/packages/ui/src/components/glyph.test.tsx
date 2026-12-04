import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Glyph, type GlyphName, glyphNames } from "./glyph";

const css = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

it("fills a selected icon", () => {
  expect(renderToStaticMarkup(<Glyph name="overview" selected />)).toMatch(/class="[^"]*_selected_/);
  expect(renderToStaticMarkup(<Glyph name="overview" />)).not.toContain("_selected_");
});

describe("every registered icon", () => {
  it.each(glyphNames)("%s draws an outline and a filled layer at both sizes", (name) => {
    for (const size of [16, 20] as const) {
      const svg = renderToStaticMarkup(<Glyph name={name} size={size} />);
      expect(svg).toContain(`width="${size}"`);
      const [outline, filled] = svg.split(/<g class="[^"]*_f_[^"]*">/);
      expect(outline).toMatch(/<(path|circle|rect)\b/);
      expect(filled).toMatch(/<(path|circle|rect)\b/);
    }
  });

  // The icons added to the board on 2026-12-04, with the transform each applies to its moving parts on hover.
  const motions: [GlyphName, string][] = [
    ["subs", "rotate(calc(var(--icon-go) * 45deg))"],
    ["ticket", "rotate(calc(var(--icon-go) * -8deg))"],
    ["speak", "rotate(calc(var(--icon-go) * -8deg))"],
    ["plugin", "scale(calc(1 + var(--icon-go) * 0.2))"],
    ["mail", "translateY(calc(var(--icon-go) * 1px))"],
    ["report", "translateY(calc(var(--icon-go) * -1px))"],
    ["help", "rotate(calc(var(--icon-go) * -14deg))"],
  ];
  it.each(motions)("%s moves on hover", (name, transform) => {
    expect(glyphNames).toContain(name);
    const rules = css("./glyph.module.css").match(new RegExp(`\\.${name} \\[data-p~="a\\d"\\][^{]*\\{[^}]*\\}`, "g"));
    expect(rules?.join("\n")).toContain(transform);
  });
});

describe("icon motion", () => {
  // Icons move only on interaction: a keyframe animation would play on mount. Route's dashes run on a transition, and
  // the one spin is Icon's, for a refresh that is under way.
  it.each(["./glyph.module.css", "./pref-icons.module.css"])("%s has no animation", (file) => {
    expect(css(file)).not.toMatch(/animation|@keyframes/);
  });

  it("keeps Icon's only animation to the spin", () => {
    const sheet = css("./icon.module.css");
    expect([...sheet.matchAll(/@keyframes\s+(\w+)/g)].map((m) => m[1])).toEqual(["spin"]);
    expect([...sheet.matchAll(/animation:\s*(\w+)/g)].map((m) => m[1])).toEqual(["spin"]);
  });

  it("times every hover transition on the water curve, except the route's dash", () => {
    const sheet = css("./glyph.module.css");
    const times = [...sheet.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1] as string);
    expect(times.length).toBeGreaterThan(0);
    for (const time of times) {
      if (time.includes("stroke-dashoffset")) continue;
      expect(time).toMatch(/var\(--dur-icon\) var\(--ease-in-water\)$/);
    }
  });
});
