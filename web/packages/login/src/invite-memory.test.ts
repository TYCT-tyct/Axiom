// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { keepInvite, keptInvite } from "./invite-memory";

const day = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the kept invite code", () => {
  it.each([
    ["the same day", 0, "abcd"],
    ["29 days later", 29 * day, "abcd"],
    ["30 days later", 30 * day, ""],
  ])("read %s is %j", (_, later, want) => {
    keepInvite("abcd", 1_000);
    expect(keptInvite(1_000 + later)).toBe(want);
  });

  it("is forgotten when the field is cleared", () => {
    keepInvite("abcd");
    keepInvite("");
    expect(keptInvite()).toBe("");
  });

  it("reads as none from storage that throws or holds something else", () => {
    localStorage.setItem("axiom.invite", "not json");
    expect(keptInvite()).toBe("");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => keepInvite("abcd")).not.toThrow();
    expect(keptInvite()).toBe("");
  });
});
