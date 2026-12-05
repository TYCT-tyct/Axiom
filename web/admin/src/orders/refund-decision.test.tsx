// @vitest-environment jsdom
import type { AdminSchemas } from "@axiom/api";
import { afterEach, expect, it, vi } from "vitest";
import { renderInDom } from "../test-dom";
import { RefundDecision } from "./refunds";

vi.mock("@axiom/app", async (original) => (await import("../test-dom")).signedIn(original));

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
});

type Refund = AdminSchemas["PaymentRefund"];
const base: Refund = { id: "rfd_1", state: "frozen" };

// The line under an approval says what that approval will really do (approvePaymentRefund), from what the refund says.
it.each([
  { name: "within the limit", refund: base, line: "Approving refunds through the payment channel at once." },
  {
    name: "the first of two",
    refund: { ...base, second_required: true },
    line: "Your approval is recorded; a second person",
  },
  {
    name: "the second of two",
    refund: { ...base, second_required: true, first_approved_by: "usr_a" },
    line: "Approving refunds at once.",
  },
  { name: "offline", refund: { ...base, via: "offline" as const }, line: "the refund needs handling offline" },
])("the approval of a refund $name says what it does", async ({ refund, line }) => {
  const { unmount } = await renderInDom(<RefundDecision kind="approve" refund={refund} onClose={() => {}} />);
  mounted.push(unmount);
  expect(document.querySelector("dialog")?.textContent).toContain(line);
});

it("the rejection says the frozen credits go back and nothing is sent", async () => {
  const { unmount } = await renderInDom(<RefundDecision kind="reject" refund={base} onClose={() => {}} />);
  mounted.push(unmount);
  expect(document.querySelector("dialog")?.textContent).toContain("returns the frozen credits to the account");
});
