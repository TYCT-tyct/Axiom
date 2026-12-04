import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Glyph, glyphNames } from "./glyph";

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
});
