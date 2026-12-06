import type { AdminSchemas } from "@axiom/api";
import type { TFunction } from "i18next";
import type { Columns, Format } from "../list-table";
import { ListTime, ShortId, State } from "../parts";
import s from "./cells.module.css";
import { refundStateText } from "./refunds";
import { refundTone } from "./states";

type Refund = AdminSchemas["PaymentRefund"];

// The refunds tab's columns, as the design's: the refund, the account, what was asked for, why, when, and where it
// stands; the refund keeps its order and channel under it, and the amount the cash, each cell two lines in the row.
export function refundsColumns(t: TFunction, format: Format): Columns<Refund> {
  return [
    {
      key: "refund",
      header: t("orders.refund.col.refund"),
      cell: (refund) => (
        <span className={s.two}>
          <ShortId id={refund.id} />
          <span>
            {t("orders.refund.col.order")} <ShortId id={refund.order_id} />
            {refund.via === "offline" ? ` · ${t("orders.refund.viaOffline")}` : ""}
          </span>
        </span>
      ),
    },
    {
      key: "account",
      header: t("orders.refund.col.account"),
      cell: (refund) => <ShortId id={refund.account_id} />,
    },
    {
      key: "amount",
      header: t("orders.refund.col.asked"),
      align: "end",
      cell: (refund) => (
        <span className={s.two}>
          <span className={s.strong}>{refund.credits ? format.money(refund.credits) : "—"}</span>
          {refund.amount ? <span>{format.pay(refund.amount)}</span> : null}
        </span>
      ),
    },
    {
      key: "reason",
      from: "lg",
      header: t("orders.refund.col.reasonColumn"),
      cell: (refund) => (
        <span className={s.ell} title={refund.reason}>
          {refund.reason ?? "—"}
        </span>
      ),
    },
    {
      key: "asked",
      from: "sm",
      header: t("orders.refund.col.askedColumn"),
      muted: true,
      cell: (refund) => <ListTime at={refund.created_at} />,
      sort: (refund) => (refund.created_at ? Date.parse(refund.created_at) : null),
    },
    {
      key: "state",
      header: t("orders.refund.col.state"),
      cell: (refund) => (
        <State tone={refundTone(refund)} tinted>
          {refundStateText(t, refund)}
        </State>
      ),
    },
  ];
}
