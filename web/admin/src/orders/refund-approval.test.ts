import { expect, it } from "vitest";
import { approvalOutcome, approveRisk } from "./refund-approval";

it("reads a first approval from the answer", () => {
  expect(approvalOutcome({ first_approved_by: "usr_first" })).toBe("first");
});

it("reports a release the dialog did not expect", () => {
  expect(approvalOutcome({ approved_by: "usr_second", second_required: true })).toBe("released");
});

it("keeps an offline release apart from a channel one", () => {
  expect(approvalOutcome({ approved_by: "usr_second", via: "offline" })).toBe("offline");
});

// What the approval about to be made does (approvePaymentRefund): within the limit one approval sends a channel refund;
// above it the first only records the approver and a second person's approval sends it; an offline one is never sent.
it.each([
  { name: "within the limit, by channel", refund: {}, risk: "refundApprove" },
  { name: "the first of two, by channel", refund: { second_required: true }, risk: "refundFirst" },
  {
    name: "the first of two, offline: still only recorded",
    refund: { second_required: true, via: "offline" },
    risk: "refundFirst",
  },
  {
    name: "the second, by channel",
    refund: { second_required: true, first_approved_by: "usr_a" },
    risk: "refundSecond",
  },
  { name: "offline, within the limit", refund: { via: "offline" }, risk: "refundOffline" },
  {
    name: "the second, offline",
    refund: { second_required: true, first_approved_by: "usr_a", via: "offline" },
    risk: "refundOffline",
  },
] as const)("an approval $name says $risk", ({ refund, risk }) => {
  expect(approveRisk(refund)).toBe(risk);
});
