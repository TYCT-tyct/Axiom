import { ApiError } from "@axiom/api";

// The registration code's mail as the form tracks it: the address it is for, as the server normalizes it, whether a
// code went there, and when another may be asked for. It belongs to that address: an address edited to another starts
// with none, so the form never says a code went to the address now in the field when it went to another.
export type CodeMail = { to: string; sent: boolean; until: number };

export const normalAddress = (address: string) => address.trim().toLowerCase();

// codeMailFor is the mail that applies to the address in the field, or none.
export function codeMailFor(mail: CodeMail | null, address: string): CodeMail | null {
  return mail !== null && mail.to === normalAddress(address) ? mail : null;
}

// secondsLeft is the whole seconds until another code may be asked for, 0 when it may be now.
export function secondsLeft(mail: CodeMail | null, now: number): number {
  return mail === null ? 0 : Math.max(0, Math.ceil((mail.until - now) / 1000));
}

// waitedOut says a failure is a send refused for the minute between codes: the button counts that wait down, so the
// form says nothing of it, and nothing is left to say once the count ends.
export const waitedOut = (kind: string | undefined, error: unknown) =>
  kind === "sendCode" && error instanceof ApiError && error.status === 429;
