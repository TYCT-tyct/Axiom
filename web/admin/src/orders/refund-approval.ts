import type { AdminSchemas } from "@axiom/api";
import type { Risk } from "../change-risk";

type Refund = AdminSchemas["PaymentRefund"];

// approvalOutcome reads the answer rather than the dialog's snapshot. Two administrators can open the same refund
// before its first approval; the second submission then releases it, and the dialog must say so.
export type RefundApprovalOutcome = "released" | "offline" | "first";

export function approvalOutcome(refund: Refund): RefundApprovalOutcome {
  if (refund.approved_by === undefined) {
    return "first";
  }
  return refund.via === "offline" ? "offline" : "released";
}

// approveRisk is what approving this refund will do, for the dialog's risk line (approvePaymentRefund): the first of two
// approvals only records the approver, whatever the refund's route; after it, or within the limit, a channel refund is
// sent at once and an offline one waits for a manual conclusion.
export function approveRisk(refund: Refund): Extract<Risk, `refund${string}`> {
  if (refund.second_required === true && refund.first_approved_by === undefined) return "refundFirst";
  if (refund.via === "offline") return "refundOffline";
  return refund.second_required === true ? "refundSecond" : "refundApprove";
}
