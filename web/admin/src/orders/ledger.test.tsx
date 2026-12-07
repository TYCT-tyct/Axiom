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
  ({ id: "01890a5d-ac96-774b-bcce-b302099a8057", account_id: "acct_1", online }) as AdminSchemas["PaidBatch"];

// A credit batch paid online has its order's ID, so where it came from is that order, a link; an offline one has no order.
it.each([
  [true, true],
  [false, false],
])("a batch paid online (%s) links to its order: %s", (online, linked) => {
  const html = cell(batchColumns(t, format) as never, "from", batch(online));
  // The orders list is keyed by the order's TypeID, not by the batch's UUID.
  expect(html.includes('href="/orders?selected=ord_01h455vb4pex5vsknk084sn02q"')).toBe(linked);
});

it("links a cash movement to the order it came from, and a movement with none to nothing", () => {
  const columns = cashColumns(t, format) as never;
  expect(cell(columns, "order", { order_id: "ord_1" })).toContain('href="/orders?selected=ord_1"');
  expect(cell(columns, "order", {})).not.toContain("href");
});

// The ledger's cash amount is signed: money in is written with a plus in the good colour, money out as it comes.
it.each([
  ["2000", "+2000", true],
  ["-500", "-500", false],
])("writes a cash amount of %s as %s, in the good colour: %s", (amount, written, good) => {
  const money = { money: (value: { amount: string }) => value.amount } as never;
  const html = cell(cashColumns(t, money) as never, "amount", { amount: { amount, currency: "USD" } });
  expect(html).toContain(`>${written}<`);
  expect(html.includes("ok")).toBe(good);
});
