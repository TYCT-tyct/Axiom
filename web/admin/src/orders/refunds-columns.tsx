import type { AdminSchemas } from "@axiom/api";
import { CellTitle } from "@axiom/boards/ds";
import { MoneyText, Text } from "@axiom/ui";
import type { TFunction } from "i18next";
import { AccountName } from "../account-name";
import type { Columns, Format } from "../list-table";
import { ListTime, ShortId, State, SubLine } from "../parts";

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
        <>
          <ShortId id={refund.id} />
          <SubLine>
            {t("orders.refund.col.order")} <ShortId id={refund.order_id} />
            {refund.via === "offline" ? ` · ${t("orders.refund.viaOffline")}` : ""}
          </SubLine>
        </>
      ),
    },
    {
      key: "account",
      header: t("orders.refund.col.account"),
      cell: (refund) => <AccountName id={refund.account_id} />,
    },
    {
      key: "amount",
      header: t("orders.refund.col.asked"),
      align: "end",
      cell: (refund) => (
        <>
          <CellTitle>{refund.credits ? <MoneyText money={refund.credits} /> : "—"}</CellTitle>
          {refund.amount ? <SubLine>{format.pay(refund.amount)}</SubLine> : null}
        </>
      ),
    },
    {
      key: "reason",
      from: "lg",
      header: t("orders.refund.col.reasonColumn"),
      cell: (refund) => (
        <Text as="span" lines={2} title={refund.reason}>
          {refund.reason ?? "—"}
        </Text>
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
