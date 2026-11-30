// @vitest-environment jsdom
import { expect, it } from "vitest";
import { destinations } from "../observe-dialog";
import { press, render, setUpBoardPages } from "../testing";
import Observe from "./observe";
import Plugins from "./plugins";

// The plugins and observability pages are drawn but their function is coming (#816, owner decision 3): nothing on them
// may change anything, and the snippet must be a request the gateway accepts.
setUpBoardPages();

// The plugin ids internal/protocol/plugins.go applyPlugin accepts.
const accepted = ["web", "file-parser", "response-healing", "context-compression"];

it("draws the four plugin switches disabled, no counts, and a snippet of accepted ids", async () => {
  const { container } = await render(<Plugins />);
  const switches = [...container.querySelectorAll<HTMLButtonElement>("button.qsw")];
  expect(switches).toHaveLength(4);
  expect(switches.every((button) => button.disabled)).toBe(true);
  expect(container.querySelector(".ppuse")).toBeNull();
  const ids = [...(container.querySelector(".qcode2")?.textContent ?? "").matchAll(/"id": "([^"]+)"/g)].map(
    (match) => match[1],
  );
  expect(ids.length).toBeGreaterThan(0);
  expect(ids.every((id) => accepted.includes(id as string))).toBe(true);
});

it.each(Object.keys(destinations))("opens %s's dialog with nothing to type and no way to connect", async (name) => {
  const { container } = await render(<Observe />);
  const cards = container.querySelectorAll(".qdst");
  expect(cards).toHaveLength(6);
  expect(container.querySelector(".qtag.ok")).toBeNull();
  await press(container.querySelector(`[data-ob="${name}"]`)?.parentElement as HTMLElement, /./);
  const dialog = document.querySelector("dialog");
  expect(dialog).not.toBeNull();
  const controls = [...(dialog as HTMLElement).querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")];
  expect(controls).toHaveLength(destinations[name]?.length ?? -1);
  expect(controls.every((control) => control.disabled)).toBe(true);
  const connect = [...(dialog as HTMLElement).querySelectorAll<HTMLButtonElement>("button")].find((button) =>
    button.textContent?.includes("connectButton"),
  );
  expect(connect?.disabled).toBe(true);
});
