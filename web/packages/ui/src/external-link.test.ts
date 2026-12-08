import { expect, it } from "vitest";
import { externalLink } from "./external-link";

it.each([
  ["https://docs.example", { target: "_blank", rel: "noopener noreferrer" }],
  ["mailto:help@example.com", {}],
  ["/models", undefined],
  ["javascript:alert(1)", undefined],
  [undefined, undefined],
])("%s", (href, expected) => {
  expect(externalLink(href)).toEqual(expected);
});
