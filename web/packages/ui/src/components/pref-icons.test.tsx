import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Icon } from "./icon";
import { Globe, LookIcon, SeaIcon, strokeFor24 } from "./pref-icons";

it.each([
  [12, 1.25],
  [14, 2],
  [16, 1.8],
  [20, 1.8],
] as const)("draws a 24 grid icon shown at %ipx with stroke %f", (size, width) => {
  expect(strokeFor24(size)).toBe(width);
});

it("gives each 24 grid icon the stroke of its shown size, and keeps the 16 grid's at 1.5", () => {
  const stroke = (markup: string) => markup.match(/stroke-width="([\d.]+)"/)?.[1];
  expect(stroke(renderToStaticMarkup(<SeaIcon dark={false} size={20} />))).toBe("1.8");
  expect(stroke(renderToStaticMarkup(<SeaIcon dark={false} size={16} />))).toBe("1.8");
  expect(stroke(renderToStaticMarkup(<Globe size={16} />))).toBe("1.8");
  expect(stroke(renderToStaticMarkup(<LookIcon look="dark" />))).toBe("2");
  expect(renderToStaticMarkup(<LookIcon look="dark" />)).toContain('width="14"');
  expect(stroke(renderToStaticMarkup(<Icon name="search" />))).toBe("1.5");
});
