// @vitest-environment jsdom
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it } from "vitest";
import zh from "../locales/zh";
import { DataTable } from "./data-table";
import { SelectionBar, useSelection } from "./selection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = { id: string; name: string; way: "relay" | "cloud" };
const rows: Row[] = [
  { id: "a", name: "North", way: "relay" },
  { id: "b", name: "Harbor", way: "relay" },
  { id: "c", name: "Pacific", way: "cloud" },
];

const i18n = createInstance();
await i18n.init({ lng: "zh", defaultNS: "common", resources: { zh: { common: zh } } });

const pause = "pause";

// A page with one selectable table in two sections and its bar; page stands for the tab, whose change clears it.
function Page({ page }: { page: string }) {
  const selection = useSelection(page);
  return (
    <>
      <DataTable<Row>
        label="accounts"
        columns={[{ key: "name", header: "name", cell: (row) => row.name }]}
        sections={[
          { key: "relay", title: "中转站", rows: rows.filter((row) => row.way === "relay") },
          { key: "cloud", title: "云厂商", rows: rows.filter((row) => row.way === "cloud") },
        ]}
        rowKey={(row) => row.id}
        select={{ selection, label: (row) => row.name }}
      />
      <SelectionBar selection={selection} unit="上游账号">
        <button type="button">{pause}</button>
      </SelectionBar>
    </>
  );
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = (page: string) =>
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Page page={page} />
      </I18nextProvider>,
    ),
  );
const box = (label: string) => host.querySelector<HTMLElement>(`[role="checkbox"][aria-label="${label}"]`);
const state = (label: string) => box(label)?.getAttribute("aria-checked");
const bar = () => host.querySelector('[aria-label="已选的上游账号"]')?.textContent ?? null;
const press = (key: string, target: EventTarget = document.body) =>
  act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it.each([
  {
    name: "a row's tick picks it, the header turns mixed and the bar counts it",
    steps: ["选择 North"],
    all: "mixed",
    relay: "mixed",
    bar: "1 个上游账号已选pause清除",
  },
  {
    name: "a section's tick picks that section's rows only",
    steps: ["全选中转站"],
    all: "mixed",
    relay: "true",
    bar: "2 个上游账号已选pause清除",
  },
  {
    name: "the header's tick picks every row on the page",
    steps: ["全选"],
    all: "true",
    relay: "true",
    bar: "3 个上游账号已选pause清除",
  },
  {
    name: "the header's tick on a full page clears it",
    steps: ["全选", "全选"],
    all: "false",
    relay: "false",
    bar: null,
  },
  {
    name: "a second press on a row unpicks it",
    steps: ["选择 North", "选择 North"],
    all: "false",
    relay: "false",
    bar: null,
  },
])("$name", ({ steps, all, relay, bar: text }) => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  render("all");
  for (const label of steps) act(() => box(label)?.click());
  expect(state("全选")).toBe(all);
  expect(state("全选中转站")).toBe(relay);
  expect(bar()).toBe(text);
});

it("clears on the bar's 清除, on Escape and on a change of page, but not on Escape in a field or a dialog", () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  render("all");
  const pickAll = () => act(() => box("全选")?.click());

  pickAll();
  act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "清除")?.click());
  expect(bar()).toBeNull();

  pickAll();
  const field = host.appendChild(document.createElement("input"));
  field.value = "north";
  press("Escape", field);
  expect(bar()).not.toBeNull();
  field.remove();

  const dialog = document.body.appendChild(document.createElement("dialog"));
  dialog.setAttribute("open", "");
  press("Escape");
  expect(bar()).not.toBeNull();
  dialog.remove();

  press("Escape");
  expect(bar()).toBeNull();

  pickAll();
  render("inbox");
  expect(bar()).toBeNull();
  expect(state("全选")).toBe("false");
  // Back on the first page, what was picked there before is gone, not restored.
  render("all");
  expect(bar()).toBeNull();
  expect(state("全选")).toBe("false");
});

it("marks a picked row", () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  render("all");
  act(() => box("选择 Harbor")?.click());
  const picked = [...host.querySelectorAll("tbody tr")].map((row) => row.hasAttribute("data-picked"));
  // The section rows come first in each body: relay's title, North, Harbor; cloud's title, Pacific.
  expect(picked).toEqual([false, false, true, false, false]);
});
