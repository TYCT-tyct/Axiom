import { expect, it } from "vitest";
import { foreignReferences, unhashed } from "./output.ts";

it("finds the files the program would not cache for good", () => {
  const files = ["assets/index-AbC123_-.js", "assets/MiSans-ab12cd34.woff2", "assets/loose.js", "assets/x-short.js"];
  expect(unhashed([...files, "robots.txt"])).toEqual(["assets/loose.js", "assets/x-short.js"]);
});

it.each([
  ['<script src="https://cdn.example.com/a.js">', 1],
  ['<link href="//fonts.example.com/x.css">', 1],
  ["@font-face{src:url(https://f.example.com/a.woff2)}", 1],
  ['@import "//f.example.com/a.css"', 1],
  ['<script src="/assets/a-AAAAAAAA.js"></script><style>a{background:url(data:image/svg+xml,%3Csvg%3E)}</style>', 0],
])("flags a reference to another origin: %s", (text, count) => {
  expect(foreignReferences(text)).toHaveLength(count);
});
