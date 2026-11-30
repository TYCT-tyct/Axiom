import { stripEmailChangeToken } from "@axiom/app";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import {
  buildChoiceRows,
  buildProfileRows,
  initialGlyph,
  validateDisplayName,
  validateEmailChange,
  zoneChoices,
} from "./settings-data";

describe("display name validation", () => {
  it("counts Unicode code points after trimming whitespace", () => {
    expect(validateDisplayName("   ")).toBe("empty");
    expect(validateDisplayName("  林知远  ")).toBeNull();
    expect(validateDisplayName(` ${"🎉".repeat(100)} `)).toBeNull();
    expect(validateDisplayName("🎉".repeat(101))).toBe("tooLong");
  });
});

describe("email change validation and hash token helpers", () => {
  it("validates format, difference from current email, and password presence", () => {
    expect(validateEmailChange("not-an-email", "user@example.com", "pw")).toBe("invalid");
    expect(validateEmailChange("USER@example.com", "user@example.com", "pw")).toBe("unchanged");
    expect(validateEmailChange("new@example.com", "user@example.com", "")).toBe("passwordRequired");
    expect(validateEmailChange("new@example.com", "user@example.com", "secret")).toBeNull();
  });

  it("extracts and removes email-change-token without dropping pathname or query", () => {
    expect(stripEmailChangeToken("/console/settings?tab=1#other=1&email-change-token=tok_456")).toEqual({
      token: "tok_456",
      cleanHref: "/console/settings?tab=1#other=1",
    });
    expect(stripEmailChangeToken("/console/settings#email-change-token=tok_123")).toEqual({
      token: "tok_123",
      cleanHref: "/console/settings",
    });
  });
});

describe("profile glyph", () => {
  it("uses display name initial before email", () => {
    expect(initialGlyph("  林知远 ", "alice@example.com")).toEqual({ glyph: "林", title: "林知远" });
    expect(initialGlyph("", "alice@example.com")).toEqual({ glyph: "A", title: "alice@example.com" });
  });
});

describe("profile and appearance rows", () => {
  const t = ((key: string, options?: Record<string, string>) =>
    options ? `${key} ${JSON.stringify(options)}` : key) as TFunction;
  const formatDate = (date: Date) => date.toISOString().slice(0, 10);

  it("shows the registration date only when the node gave one", () => {
    const rows = (registeredAt?: string) =>
      buildProfileRows({
        t,
        name: "A",
        email: "a@example.com",
        nameAvailable: true,
        nameFeedback: null,
        registeredAt,
        formatDate,
      });
    expect(rows().map((row) => row.key)).toEqual(["avatar", "name", "email:a@example.com"]);
    const dated = rows("2026-05-01T08:00:00Z");
    expect(dated.at(-1)).toMatchObject({ key: "registered", f2: "settings.profile.registered", f7: "2026-05-01" });
  });

  it("offers the system zone first, each choice with its local time, and tags the chosen one", () => {
    const choices = zoneChoices(t, "en", new Date("2026-11-06T03:14:00Z"));
    expect(choices[0]?.key).toBe("");
    expect(choices.find((choice) => choice.key === "Asia/Tokyo")?.hint).toBe("12:14 GMT+9");
    const rows = buildChoiceRows(t, choices, "Asia/Tokyo");
    expect(rows.filter((row) => row.kind === "0").map((row) => row.key)).toEqual(["Asia/Tokyo"]);
    expect(rows.filter((row) => row.kind === "1")).toHaveLength(choices.length - 1);
  });
});
