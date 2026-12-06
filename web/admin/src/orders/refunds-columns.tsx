import type { AdminSchemas } from "@axiom/api";
import type { TFunction } from "i18next";
import type { Columns, Format } from "../list-table";
import { ListTime, ShortId, State } from "../parts";
import s from "./cells.module.css";
import { refundStateText } from "./refunds";
import { refundTone } from "./states";

type Refund = AdminSchemas["PaymentRefund"];

// The refunds tab's columns, as the design's: the refund, the account, what was asked for, why, when, and where it
// stands. The order, the channel and the cash are the drawer's.
export function refundsColumns(t: TFunction, format: Format): Columns<Refund> {
  return [
    { key: "refund", header: t("orders.refund.col.refund"), cell: (refund) => <ShortId id={refund.id} /> },
    {
      key: "account",
      header: t("orders.refund.col.account"),
      cell: (refund) => <ShortId id={refund.account_id} />,
    },
    {
      key: "amount",
      header: t("orders.refund.col.asked"),
      align: "end",
      cell: (refund) => <span className={s.strong}>{refund.credits ? format.money(refund.credits) : "—"}</span>,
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
      cell: (refund) => <State tone={refundTone(refund)}>{refundStateText(t, refund)}</State>,
    },
  ];
}
