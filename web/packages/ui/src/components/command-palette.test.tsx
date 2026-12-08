// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { CommandPalette } from "./command-palette";
import type { PaletteSection } from "./palette-sources";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has the element but not its modal methods.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};

Element.prototype.scrollIntoView ??= () => undefined;

const item = (key: string, label: string) => ({ key, label, onSelect: () => undefined });
const text = { label: "search", placeholder: "search", empty: () => "none", move: "", open: "", close: "" };

it("lists a found source's items as they are after the matches, and tells the app the query", () => {
  const heard: string[] = [];
  const sections: PaletteSection[] = [
    { label: "pages", idle: true, items: [item("users", "用户管理"), item("orders", "订单")] },
    // A server found this user by the start of an email the page names do not hold.
    { label: "found", found: true, items: [item("user:1", "lin@example.com")] },
  ];
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() =>
    root.render(
      <CommandPalette
        open
        onOpenChange={() => undefined}
        sections={sections}
        text={text}
        onQuery={(query) => heard.push(query)}
      />,
    ),
  );
  const options = () => [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent);
  expect(options().some((words) => words?.includes("lin@example.com"))).toBe(false);
  const input = document.querySelector<HTMLInputElement>('[role="combobox"]');
  act(() => {
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "用户");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(heard).toEqual(["用户"]);
  expect(
    options().map((words) => (words?.includes("lin@") ? "found" : words?.includes("用户管理") ? "page" : words)),
  ).toEqual(["page", "found"]);
  act(() => document.querySelector("dialog")?.close());
  expect(heard.at(-1)).toBe("");
  act(() => root.unmount());
  host.remove();
});
