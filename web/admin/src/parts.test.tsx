import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Json, State } from "./parts";

// A long record scrolls inside its box (max-h-96): axe's scrollable-region-focusable fails a box keyboard users cannot
// focus, so the box is a named region in the tab order.
it("puts a record in a named region keyboard users can focus to scroll", () => {
  const html = renderToStaticMarkup(<Json value={{ route: ["a", "b"] }} label="Route" />);
  expect(html).toMatch(/<pre[^>]* role="region" aria-label="Route" tabindex="0"/);
  expect(html).toContain("&quot;route&quot;");
});

// A state is the design's dot and its words, never a tint (状态和标签): State keeps its tones and now draws them as a
// StatusDot.
it.each([
  ["good", "ok"],
  ["warn", "warn"],
  ["bad", "bad"],
  ["neutral", "neutral"],
] as const)("draws the %s state as a %s dot beside its words", (tone, dot) => {
  const html = renderToStaticMarkup(<State tone={tone}>{"Working"}</State>);
  expect(html).toMatch(new RegExp(`<i class="[^"]*${dot}[^"]*" aria-hidden="true"></i>Working`));
  expect(html).not.toContain("qtag");
});
