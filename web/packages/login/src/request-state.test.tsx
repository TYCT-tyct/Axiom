// @vitest-environment jsdom
import { ApiError } from "@axiom/api";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { Attempt } from "./attempt";
import type { Stage } from "./login-frame";
import { unanswered, useEmailStep } from "./request-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const failure = (status: number, code: string) => new ApiError(status, null, { body: { error: { code } } });

let held: ReturnType<typeof useEmailStep>;
function Probe({ attempt }: { attempt: Attempt }) {
  held = useEmailStep({ hear: () => {} } as unknown as Stage, attempt, "register", () => false);
  return null;
}

// A site that cannot send mail answers 503 email_unavailable: a refusal the form says, not a request that may have gone
// through; any other 503 may have.
it("says a mail-less site's refusal on the form and does not call it unanswered", async () => {
  expect(unanswered(failure(503, "email_unavailable"))).toBe(false);
  expect(unanswered(failure(503, "unavailable"))).toBe(true);
  const attempt = { kind: null, failure: { kind: "register", error: failure(503, "email_unavailable") } } as Attempt;
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe attempt={attempt} />));
  expect(held.formProblem).toBe("errors.email_unavailable");
  act(() => root.unmount());
});
