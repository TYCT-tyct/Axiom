import type { Schemas } from "@axiom/api";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import {
  buildAuthRows,
  buildSessionRows,
  flattenInvitees,
  passkeyRegistrationAvailability,
  sortSessions,
  totpStatus,
  validatePasswordChange,
  validateTotpReplace,
} from "./security-data";

describe("authenticator status and actions", () => {
  const t = ((key: string) => key) as TFunction;

  it.each([
    // a server that says so: totp_enabled decides, whatever the passkeys
    { totp: false, mfa: true, passkeys: 1, hint: "off", actions: ["enable"] },
    { totp: true, mfa: true, passkeys: 1, hint: "on", actions: ["replace", "regenerate"] },
    // an older server without the field: inferred from mfa_enabled and the passkeys
    { totp: undefined, mfa: false, passkeys: undefined, hint: "off", actions: ["enable"] },
    { totp: undefined, mfa: true, passkeys: 0, hint: "on", actions: ["replace", "regenerate"] },
    { totp: undefined, mfa: true, passkeys: 1, hint: "unknown", actions: ["enable", "replace", "regenerate"] },
    { totp: undefined, mfa: true, passkeys: undefined, hint: "unknown", actions: ["enable", "replace", "regenerate"] },
  ])(
    "shows $hint with totp_enabled=$totp, $passkeys passkeys and mfa_enabled=$mfa",
    ({ totp, mfa, passkeys, hint, actions }) => {
      const rows = buildAuthRows(t, totpStatus(totp, mfa, passkeys)).slice(1);
      expect(rows[0]?.f3).toMatch(new RegExp(`^security\\.twoStep\\.${hint}\\b`));
      expect(rows.map((row) => row.f7)).toEqual(actions.map((action) => `security.twoStep.${action}`));
    },
  );
});

describe("session device sorting", () => {
  it("places current device first and sorts remaining devices newest first", () => {
    const sorted = sortSessions([
      { id: "s1", current: false, last_seen_at: "2026-10-20T08:00:00Z" },
      { id: "s2", current: true, last_seen_at: "2026-10-18T08:00:00Z" },
      { id: "s3", current: false, last_seen_at: "2026-10-22T08:00:00Z" },
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["s2", "s3", "s1"]);
  });
});

describe("password and TOTP replacement validation", () => {
  it("validates current password, minimum 12 code points, match, and difference", () => {
    expect(validatePasswordChange("", "123456789012", "123456789012")).toBe("currentMissing");
    expect(validatePasswordChange("oldpass12345", "short", "short")).toBe("tooShort");
    expect(validatePasswordChange("oldpass12345", "newpassword12", "different1234")).toBe("mismatch");
    expect(validatePasswordChange("samepassword1", "samepassword1", "samepassword1")).toBe("same");
    expect(validatePasswordChange("oldpass12345", "brandnewpass1", "brandnewpass1")).toBeNull();
  });

  it("requires proof of current factor and a 6-digit code from the new secret", () => {
    expect(validateTotpReplace("", "123456")).toBe("currentMissing");
    expect(validateTotpReplace("654321", "12345")).toBe("newInvalid");
    expect(validateTotpReplace("aaaa-bbbb-cccc-dddd", "123456")).toBeNull();
  });
});

describe("invitations pagination and 404 fallback", () => {
  it("reports unavailable cleanly when backend node returns 404", () => {
    const flat = flattenInvitees({
      pages: [{ available: false, invitees: [], next_cursor: null }],
      pageParams: [undefined],
    });
    expect(flat.available).toBe(false);
    expect(flat.invitees).toEqual([]);
  });

  it("merges multi-page invitees and propagates API invite link", () => {
    const page1: Schemas["Invitee"][] = [{ registered_at: "2026-10-20T08:00:00Z", available: true }];
    const page2: Schemas["Invitee"][] = [{ registered_at: "2026-10-19T08:00:00Z", available: false }];
    const flat = flattenInvitees({
      pages: [
        { available: true, link: "https://example.com/register?invite=CODE", invitees: page1, next_cursor: "c1" },
        { available: true, invitees: page2, next_cursor: null },
      ],
      pageParams: [undefined, "c1"],
    });
    expect(flat.available).toBe(true);
    expect(flat.link).toBe("https://example.com/register?invite=CODE");
    expect(flat.invitees).toHaveLength(2);
    expect(flat.invitees[1]?.available).toBe(false);
  });
});

describe("passkey registration availability", () => {
  const baseSite: Schemas["Site"] = {
    name: "Axiom",
    currency: "USD",
    key_prefix: "sk-",
    registration: "invite",
    passkeys: true,
    login_domain: "console.example.com",
    login_origin: "https://console.example.com",
  };

  it("requires browser support, site passkeys flag, and matching login origin or domain", () => {
    expect(
      passkeyRegistrationAvailability(baseSite, { origin: "https://console.example.com", hostname: "x" }, false),
    ).toBe("unsupported");
    expect(
      passkeyRegistrationAvailability(
        { ...baseSite, passkeys: false },
        { origin: "https://console.example.com", hostname: "console.example.com" },
        true,
      ),
    ).toBe("site_disabled");
    expect(
      passkeyRegistrationAvailability(
        baseSite,
        { origin: "https://other.example.com", hostname: "other.example.com" },
        true,
      ),
    ).toBe("wrong_domain");
    expect(
      passkeyRegistrationAvailability(
        baseSite,
        { origin: "https://console.example.com", hostname: "console.example.com" },
        true,
      ),
    ).toBe("ready");
    expect(
      passkeyRegistrationAvailability(
        { ...baseSite, login_origin: undefined },
        { origin: "https://console.example.com", hostname: "console.example.com" },
        true,
      ),
    ).toBe("ready");
  });
});

describe("password row and device rows", () => {
  const t = ((key: string, options?: Record<string, string>) =>
    options ? `${key} ${JSON.stringify(options)}` : key) as TFunction;
  const formatDateTime = (date: Date) => date.toISOString().slice(0, 10);

  it("tells when the password was last set, or that no date is recorded yet", () => {
    const hint = (changedAt?: string) => buildAuthRows(t, "off", { changedAt, formatDateTime })[0]?.f3;
    expect(hint("2026-11-30T08:00:00Z")).toContain('security.password.changedAt {"date":"2026-11-30"}');
    expect(hint(undefined)).toContain("security.password.changedUnknown");
    expect(buildAuthRows(t, "off")[0]?.f3).toContain("security.password.changedUnknown");
  });

  it("shows where a device is in the active language, and that it is unknown when the node cannot tell", () => {
    const sessions = [
      { id: "s1", client: "Chrome", ip_group: "203.0.113.7", location: { zh: "深圳", en: "Shenzhen" } },
      { id: "s2", client: "curl", ip_group: "10.0.0.5" },
    ];
    const rowsIn = (language: string) =>
      buildSessionRows(t, formatDateTime, language, { status: "ready", data: { available: true, sessions } });
    expect(rowsIn("zh-CN")[0]?.f2).toContain('"city":"深圳"');
    expect(rowsIn("en")[0]?.f2).toContain('"city":"Shenzhen"');
    expect(rowsIn("en")[1]?.f2).toContain('"city":"security.sessions.unknownPlace"');
    expect(rowsIn("zh-CN")[1]?.f2).toContain('"city":"security.sessions.unknownPlace"');
  });
});
