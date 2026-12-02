import type { AdminSchemas } from "@axiom/api";
import { expect, it } from "vitest";
import { isProblem } from "./change";
import { codeState, readCodeCreate } from "./registration-code-rules";

const now = Date.parse("2026-12-01T00:00:00Z");
const code = (over: Partial<AdminSchemas["RegistrationCode"]>): AdminSchemas["RegistrationCode"] => ({
  id: "rc_1",
  prefix: "abcd",
  note: "",
  uses: 0,
  created_at: "2026-11-01T00:00:00Z",
  revoked: false,
  ...over,
});

it.each([
  [{}, "active"],
  [{ uses: 9, max_uses: 10 }, "active"],
  [{ uses: 10, max_uses: 10 }, "used"],
  [{ expires_at: "2026-11-30T00:00:00Z" }, "expired"],
  [{ expires_at: "2026-12-02T00:00:00Z" }, "active"],
  [{ revoked: true, expires_at: "2026-11-30T00:00:00Z", uses: 3, max_uses: 3 }, "revoked"],
])("derives the state of %o as %s", (over, state) => {
  expect(codeState(code(over), now)).toBe(state);
});

const words = { noteInvalid: "note", usesInvalid: "uses", expiresInvalid: "expires" };

it("reads empty fields as no note, unlimited uses and no expiry", () => {
  expect(readCodeCreate({ note: " ", max_uses: "", expires_at: "" }, words)).toEqual({
    note: undefined,
    max_uses: undefined,
    expires_at: undefined,
  });
  expect(readCodeCreate({ note: " spring ", max_uses: "50" }, words)).toMatchObject({ note: "spring", max_uses: 50 });
});

it.each([
  [{ note: "x".repeat(101) }, "note"],
  [{ max_uses: "0" }, "uses"],
  [{ max_uses: "100001" }, "uses"],
  [{ max_uses: "2.5" }, "uses"],
  [{ expires_at: "2000-01-01T00:00" }, "expires"],
])("refuses %o", (values, problem) => {
  const read = readCodeCreate(values, words);
  expect(isProblem(read) ? read.problem : null).toBe(problem);
});
