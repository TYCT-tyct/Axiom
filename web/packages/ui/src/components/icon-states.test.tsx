import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SegmentedControl } from "./segmented-control";

const selectedIcons = (markup: string) => markup.match(/<svg[^>]*class="[^"]*_selected_/g)?.length ?? 0;

describe("an item that is the current one shows its icon solid", () => {
  it("in a segmented control, for the chosen option only", () => {
    const options = [
      { value: "x", label: "X", icon: "overview" as const },
      { value: "y", label: "Y", icon: "usage" as const },
    ];
    const markup = renderToStaticMarkup(<SegmentedControl label="l" value="y" options={options} onChange={() => {}} />);
    expect(selectedIcons(markup)).toBe(1);
  });
});

// Every field with a magnifier draws it as the Glyph, which moves on hover when its field sets --icon-hover; the plain
// Icon never moves. The sources are read so that a field added later is held to the same rule.
describe("search fields", () => {
  const web = new URL("../../../../", import.meta.url).pathname;
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (name === "node_modules") return [];
      return statSync(path).isDirectory() ? files(path) : [path];
    });
  const sources = ["packages/ui/src", "console/src", "admin/src", "site/src"]
    .flatMap((dir) => files(join(web, dir)))
    .filter((path) => /\.tsx$/.test(path) && !/\.test\./.test(path));

  it("never draw the magnifier as the plain Icon", () => {
    const plain = sources.filter((path) => /<Icon\s+name="search"/.test(readFileSync(path, "utf8")));
    expect(plain).toEqual([]);
  });

  it.each([
    ["language-list.module.css", ".search:hover"],
    ["table-toolbar.module.css", ".search:hover"],
    ["command-palette.module.css", ".field:hover"],
  ])("%s lets the hovered field move its magnifier", (file, selector) => {
    const sheet = readFileSync(new URL(file, import.meta.url), "utf8");
    const block = sheet.match(new RegExp(`${selector.replace(".", "\\.")} \\{[^}]*\\}`));
    expect(block?.[0]).toContain("--icon-hover: 1");
  });
});
