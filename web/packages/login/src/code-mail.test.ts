import { ApiError } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { type CodeMail, codeMailFor, secondsLeft, waitedOut } from "./code-mail";

const mail: CodeMail = { to: "a@example.com", sent: true, until: 60_000 };

describe("the code's mail", () => {
  it.each([
    ["the same address", "a@example.com", mail],
    ["the same address as typed otherwise", "  A@Example.com ", mail],
    ["another address", "b@example.com", null],
    ["an emptied field", "", null],
  ])("for %s is %j", (_, address, want) => {
    expect(codeMailFor(mail, address)).toEqual(want);
  });

  it.each([
    [0, 60],
    [59_001, 1],
    [60_000, 0],
    [90_000, 0],
  ])("at %i ms leaves %i seconds", (now, want) => {
    expect(secondsLeft(mail, now)).toBe(want);
  });

  it("leaves no wait for an address with none", () => {
    expect(secondsLeft(null, 0)).toBe(0);
  });

  it.each([
    ["sendCode", 429, true],
    ["sendCode", 503, false],
    ["register", 429, false],
  ])("a %s refusal of %i is the button's to show: %s", (kind, status, want) => {
    expect(waitedOut(kind, new ApiError(status, null, { body: { error: { code: "rate_limited" } } }))).toBe(want);
  });
});
