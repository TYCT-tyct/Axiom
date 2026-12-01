import { expect, it } from "vitest";
import { helpLinkValid } from "./site-settings-write";

it.each([
  ["", true],
  ["https://docs.example.com/start?x=1", true],
  ["mailto:help@example.com", true],
  ["http://docs.example.com", false],
  ["javascript:alert(1)", false],
  ["/docs", false],
  ["https://example.com/a b", false],
  [`https://example.com/${"a".repeat(481)}`, false],
])("the help link %s is valid: %s", (link, valid) => {
  expect(helpLinkValid(link)).toBe(valid);
});
