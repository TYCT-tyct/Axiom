// @vitest-environment jsdom
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it } from "vitest";
import en from "../locales/en";
import zh from "../locales/zh";
import { LineChart } from "./chart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createInstance();
let root: Root;
let host: HTMLElement;

beforeEach(async () => {
  await i18n.init({ lng: "zh", defaultNS: "common", resources: { zh: { common: zh }, en: { common: en } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const at = (day: number) => new Date(Date.UTC(2026, 10, day, 20));

// A slot with no value is a gap in a line, not a zero: the line breaks there (a lone point after it is a dot of its own)
// and the table for a screen reader says so; a bar chart still reads a missing key as 0.
it("breaks a line where a slot has no value, and says so in the table", () => {
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <LineChart
          label="u"
          empty="-"
          series={[{ key: "a", label: "alpha" }]}
          points={[
            { at: at(9), values: { a: 4 } },
            { at: at(10), values: { a: 6 } },
            { at: at(11), values: {} },
            { at: at(12), values: { a: 5 } },
          ]}
          unit="count"
          step="day"
        />
      </I18nextProvider>,
    ),
  );
  const line = [...host.querySelectorAll("path")].map((path) => path.getAttribute("d")).find((d) => d?.startsWith("M"));
  expect(line?.match(/M/g)?.length).toBe(2);
  const rows = [...host.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent));
  expect(rows[2]?.[1]).toBe("—");
});
