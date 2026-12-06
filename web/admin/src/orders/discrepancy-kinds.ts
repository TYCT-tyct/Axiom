import type { TFunction } from "i18next";

// The kinds of payment difference the payments module records (internal/payments: credit.go, dispute.go, reconcile.go,
// refund_send.go), by their code. A kind a newer node writes that these words do not name is shown as its code.
export const discrepancyKinds = [
  "unmatched_payment",
  "confirmation_mismatch",
  "invalid_payment",
  "amount_mismatch",
  "late_payment",
  "invalid_credit",
  "account_closed",
  "credit_conflict",
  "multiple_payment",
  "trade_no_conflict",
  "dispute_unmatched",
  "dispute_order",
  "dispute_amount",
  "dispute_invalid",
  "dispute_refund_in_flight",
  "dispute_second",
  "dispute_status",
  "dispute_unpaid",
  "usage",
  "ledger",
  "refund_unknown",
] as const;

const known = (kind: string): kind is (typeof discrepancyKinds)[number] =>
  (discrepancyKinds as readonly string[]).includes(kind);

export function discrepancyKind(t: TFunction, kind: string | undefined): string {
  if (!kind) return "—";
  return known(kind) ? t(`discrepancies.kinds.${kind}`) : kind;
}
