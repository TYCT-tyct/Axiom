import type { AdminSchemas } from "@axiom/api";
import { useFormat } from "@axiom/ui";
import type { TFunction } from "i18next";
import { AccountName } from "../account-name";
import type { Columns } from "../list-table";
import { ListTime, ShortId, State, SubLine } from "../parts";
import { CreditedAmount, PaidAmount } from "./order-amounts";
import { orderTone } from "./states";

type Order = AdminSchemas["PaymentOrder"];

function QuotedAmount({ order }: { order: Order }) {
  const format = useFormat();
  return order.total ? format.pay(order.total) : "—";
}

// The orders tab's columns: the order and its channel, the account, what the channel took and what was credited (the money
// rules of order-amounts.ts), when, and where it stands.
export function ordersColumns(t: TFunction): Columns<Order> {
  return [
    {
      key: "order",
      header: t("orders.col.order"),
      cell: (order) => (
        <>
          <ShortId id={order.id} />
          <SubLine>{order.merchant_name}</SubLine>
        </>
      ),
    },
    {
      key: "account",
      header: t("orders.col.account"),
      cell: (order) => <AccountName id={order.account_id} />,
    },
    {
      key: "quote",
      header: t("orders.cash.col.amount"),
      align: "end",
      cell: (order) => <QuotedAmount order={order} />,
    },
    {
      key: "paid",
      from: "sm",
      header: t("orders.col.total"),
      align: "end",
      cell: (order) => <PaidAmount order={order} />,
    },
    { key: "method", from: "sm", header: t("orders.col.method"), cell: (order) => order.method || "—" },
    {
      key: "credited",
      from: "lg",
      header: t("orders.col.credits"),
      align: "end",
      cell: (order) => <CreditedAmount order={order} />,
    },
    {
      key: "created",
      from: "lg",
      header: t("orders.col.time"),
      muted: true,
      cell: (order) => <ListTime at={order.created_at} />,
      sort: (order) => (order.created_at ? Date.parse(order.created_at) : null),
    },
    {
      key: "state",
      header: t("orders.col.state"),
      cell: (order) =>
        order.state ? <State tone={orderTone(order.state)}>{t(`orders.state.${order.state}`)}</State> : "—",
    },
  ];
}
