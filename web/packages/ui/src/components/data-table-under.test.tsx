// @vitest-environment jsdom
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { expect, it } from "vitest";
import zh from "../locales/zh";
import { DataTable } from "./data-table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = { id: string };

it("stacks an under column in the cell of the nearest column a phone shows, and keeps one with none before it", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "zh", defaultNS: "common", resources: { zh: { common: zh } } });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <DataTable<Row>
          label="rows"
          rows={[{ id: "a" }]}
          rowKey={(row) => row.id}
          columns={[
            { key: "lone", header: "lone", under: true, cell: () => "lone value" },
            { key: "status", header: "status", cell: () => "status value" },
            { key: "lines", header: "lines", from: "md", cell: () => "lines value" },
            { key: "balance", header: "balance", under: true, cell: () => "balance value" },
          ]}
        />
      </I18nextProvider>,
    ),
  );
  const heads = [...host.querySelectorAll("th")];
  const cells = [...host.querySelectorAll("td")];
  // The balance is in the status cell, below the status, and its own column goes on a phone.
  expect(cells[1]?.textContent).toBe("status valuebalance value");
  expect(heads[3]?.className).toContain("fromsm");
  // The first column has nothing before it to go under: it stays as it is.
  expect(heads[0]?.className).not.toContain("fromsm");
  expect(cells[0]?.textContent).toBe("lone value");
  act(() => root.unmount());
});
