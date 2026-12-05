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
