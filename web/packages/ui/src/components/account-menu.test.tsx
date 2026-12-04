// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { AccountMenu } from "./account-menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("shows the current entry's icon solid and the others outlined", () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() =>
    root.render(
      <AccountMenu
        open
        user={{ initial: "A", name: "A", email: "a@x.test" }}
        entries={[
          { href: "/a", label: "A", icon: "usage", current: true },
          { href: "/b", label: "B", icon: "keys" },
        ]}
        dark
        onClose={() => {}}
        onSignOut={() => {}}
      />,
    ),
  );
  const solid = (label: string) =>
    [...host.querySelectorAll("a")]
      .find((a) => a.textContent === label)
      ?.querySelector("svg")
      ?.getAttribute("class")
      ?.includes("_selected_");
  expect(solid("A")).toBe(true);
  expect(solid("B")).toBe(false);
  act(() => root.unmount());
  host.remove();
});
