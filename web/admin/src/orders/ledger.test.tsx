import type { AdminSchemas } from "@axiom/api";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { batchColumns, cashColumns } from "./ledger";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ search, children }: { search: { selected: string }; children: React.ReactNode }) => (
    <a href={`/orders?selected=${search.selected}`}>{children}</a>
  ),
}));

const t = ((key: string, values?: { order?: string }) => `${key}${values?.order ?? ""}`) as never;
const format = {} as never;
const cell = (columns: { key: string; cell: (row: never) => React.ReactNode }[], key: string, row: unknown) =>
  renderToStaticMarkup(<>{columns.find((column) => column.key === key)?.cell(row as never)}</>);

const batch = (online: boolean) =>
  ({ id: "0192a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b", account_id: "acct_1", online }) as AdminSchemas["PaidBatch"];

// A credit batch paid online has its order's ID, so its number opens that order; an offline one has no order.
it.each([
  [true, true],
  [false, false],
])("a batch paid online (%s) links to its order: %s", (online, linked) => {
  const html = cell(batchColumns(t, format) as never, "id", batch(online));
  expect(html.includes('href="/orders?selected=0192a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b"')).toBe(linked);
});

it("links a cash movement to the order it came from, and a movement with none to nothing", () => {
  const columns = cashColumns(t, format) as never;
  expect(cell(columns, "source", { order_id: "ord_1" })).toContain('href="/orders?selected=ord_1"');
  expect(cell(columns, "source", {})).not.toContain("href");
});
