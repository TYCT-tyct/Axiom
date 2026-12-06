import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stampHolds } from "../boards.ts";
import type { AdminBoard } from "./admin-board.ts";
import { adminSheet, widthQueries } from "./admin-sheet.ts";
import { JSDOM } from "./template.ts";

const phone = "@container ov (max-width: 599.98px)";
const tablet = "@container ov (min-width: 600px) and (max-width: 1099.98px)";

describe("widthQueries", () => {
  it.each([
    ["a phone rule", ".ov .adapp.ad-p .x{a:1}", `${phone}{.ov .adapp .x{a:1}}`],
    ["a tablet rule", ".adapp.ad-t .x{a:1}", `${tablet}{.adapp .x{a:1}}`],
    ["a desktop rule", ".adapp.ad-d .x{a:1}", "@container ov (min-width: 1100px){.adapp .x{a:1}}"],
    [
      "a rule for all but the tablet",
      ".adapp:not(.ad-t) .x{a:1}",
      "@container ov not ((min-width: 600px) and (max-width: 1099.98px)){.adapp .x{a:1}}",
    ],
    ["the console's phone mark", ".ov .app2.phn .gbar{a:1}", `${phone}{.ov .app2 .gbar{a:1}}`],
    ["a bare mark, which stands for the root", ".phn .x{a:1}", `${phone}{.app2 .x{a:1}}`],
    ["a list split by width, the plain part first", ".a,.adapp.ad-p .b{c:1}", `.a{c:1}${phone}{.adapp .b{c:1}}`],
    [
      "a rule inside a media query",
      "@media (hover:hover){.adapp.ad-p .x{a:1}}",
      `@media (hover:hover){${phone}{.adapp .x{a:1}}}`,
    ],
    ["a rule without a mark, as written", ".x{a:1}", ".x{a:1}"],
  ])("rewrites %s", (_, css, expected) => {
    expect(widthQueries(css)).toBe(expected);
  });

  it("refuses a selector with two marks", () => {
    expect(() => widthQueries(".adapp.ad-p .x.ad-d{a:1}")).toThrow(/two width marks/);
  });
});

it("keeps the rules the drawn views match and drops the rest", () => {
  const { document } = new JSDOM('<div class="board ax ov"><div class="app2 adapp"><b class="shown"></b></div></div>')
    .window;
  const board = { routes: [], root: document.querySelector(".board"), show() {}, component: { adTabDef: {} } };
  const sheet = adminSheet(
    ".adapp.ad-p .shown{a:1}.never{b:2}.adapp .toggled{c:3}",
    "el.classList.add('toggled')",
    board as unknown as AdminBoard,
    document.createElement("div"),
  );
  expect(sheet).toContain("a:1");
  expect(sheet).not.toContain("b:2");
  expect(sheet).toContain("c:3");
});

it.each([
  ["as made", "abc", true],
  ["made from another source", "other", false],
  ["edited by hand", "abc", false, ".x{a:2}"],
])("reuses the admin sheet only when it is %s", (_, source, holds, body = ".x{a:1}") => {
  const made = `/* @generated */\n/* source abc body ${createHash("sha256").update(".x{a:1}").digest("hex").slice(0, 16)} */\n${body}`;
  expect(stampHolds(made, source)).toBe(holds);
});

it("includes the desktop settings rail and the links in the phone More sheet", () => {
  const css = readFileSync(new URL("../../packages/boards/src/AxAdmin/admin.css", import.meta.url), "utf8");
  for (const selector of [".adsl", ".adrail", ".qmg", ".qmi"]) expect(css).toContain(selector);
});
