import { describe, expect, it } from "vitest";
import { deactivationIssue } from "./settings-deactivation";

describe("deactivationIssue", () => {
  const ok = { email: " Owner@Example.com ", password: "secret", code: "", totp: false, own: "owner@example.com" };
  it.each([
    ["the account's email in any case", ok, null],
    ["another email", { ...ok, email: "someone@example.com" }, "emailMismatch"],
    ["no password", { ...ok, password: "" }, "passwordRequired"],
    ["no code with TOTP on", { ...ok, totp: true }, "codeRequired"],
    ["a code with TOTP on", { ...ok, totp: true, code: "123456" }, null],
  ] as const)("%s", (_, form, want) => {
    expect(deactivationIssue(form)).toBe(want);
  });
});
