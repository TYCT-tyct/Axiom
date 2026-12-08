// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { TableToolbar } from "@axiom/boards/ds";
import { act } from "react";
import { useTranslation } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ListTable } from "./list-table";
import { ordersColumns } from "./orders/orders-columns";
import { renderInDom } from "./test-dom";

type Order = AdminSchemas["PaymentOrder"];

// The account column names its account only for a session that may read accounts; this one may not.
vi.mock("@axiom/app", async (original) => (await import("./test-dom")).signedIn(original, []));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const order = (id: string): Order =>
  ({
    id,
    account_id: "acct_01",
    merchant_name: "Alipay",
    method: "alipay",
    state: "paid",
    created_at: "2026-11-01T00:00:00Z",
  }) as Order;

function Orders({ data }: { data: Order[] | undefined }) {
  const { t } = useTranslation();
  const query = {
    status: data ? ("success" as const) : ("pending" as const),
    data,
    error: null,
    errorUpdatedAt: 0,
    refetch: () => undefined,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: () => undefined,
  };
  return (
    <ListTable<Order>
      label="orders"
      unit="orders"
      search={{ label: "search", value: "", onChange: () => {} }}
      query={query}
      rows={data ?? []}
      loaded={data?.length ?? 0}
      rowKey={(row) => row.id ?? ""}
      narrowed={false}
      empty={{ title: "none", body: "none" }}
      columns={ordersColumns(t)}
    />
  );
}

const headers = (root: ParentNode) => [...root.querySelectorAll("thead th")].map((th) => th.textContent);

// A list page waiting for its rows draws its own card and table in the loading look: the same card and columns as the
// list it stands in for, with rows of placeholder values, hidden from assistive technology, and only from 300ms.
it("draws the list's own card and columns while its rows are read", async () => {
  const { container, unmount } = await renderInDom(<Orders data={undefined} />);
  expect(container.querySelector("[data-loading]")).toBeNull();
  expect(container.querySelector("table")).toBeNull();
  await act(async () => vi.advanceTimersByTime(300));
  const skeleton = container.querySelector("[data-loading]");
  expect(skeleton?.getAttribute("aria-hidden")).toBe("true");
  expect(skeleton?.closest("section")?.className).toContain("qcard");
  expect(skeleton?.querySelectorAll("tbody tr")).toHaveLength(8);
  expect(container.querySelector('[role="status"]')?.textContent).not.toBe("");
  // The count is not known yet, so it is neither shown nor announced, never as 0.
  expect(container.querySelector("search")?.textContent).not.toMatch(/\d/);
  const loadingHeaders = headers(container);
  const loadingCards = container.querySelectorAll(".qcard").length;
  await unmount();

  const loaded = await renderInDom(<Orders data={[order("ord_1"), order("ord_2")]} />);
  expect(headers(loaded.container)).toEqual(loadingHeaders);
  expect(loaded.container.querySelectorAll(".qcard")).toHaveLength(loadingCards);
  expect(loaded.container.querySelectorAll("section.qcard.flush.adtc > .qtw > table.qtbl.adt tbody tr")).toHaveLength(
    2,
  );
  expect(loaded.container.querySelector(".adtool > label.adsrch input")).not.toBeNull();
  expect(loaded.container.querySelector("[data-loading]")).toBeNull();
  expect(loaded.container.querySelector('search [role="status"]')?.textContent).toBe("2 orders");
  await loaded.unmount();
});

it("focuses the toolbar with / and clears the current search on Escape", async () => {
  const change = vi.fn();
  const view = await renderInDom(
    <TableToolbar label="users" unit="rows" search={{ label: "Find", value: "ab", onChange: change }} />,
  );
  const input = view.container.querySelector("input");
  const press = (target: EventTarget | null, key: string) =>
    act(() => {
      target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  press(document.body, "/");
  expect(document.activeElement).toBe(input);
  press(input, "Escape");
  expect(change).toHaveBeenCalledWith("");
  const other = document.body.appendChild(document.createElement("input"));
  other.focus();
  press(other, "/");
  expect(document.activeElement).toBe(other);
  other.remove();
  await view.unmount();
});
