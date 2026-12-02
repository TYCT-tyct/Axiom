import type { AdminSchemas } from "@axiom/api";
import { toInstant } from "@axiom/app";
import type { Problem } from "./change";

type RegistrationCode = AdminSchemas["RegistrationCode"];
export type CodeCreate = Omit<AdminSchemas["RegistrationCodeCreate"], "reason">;
export type CodeState = "active" | "revoked" | "expired" | "used";

// The server stores revoked, uses and the expiry; expired and used up follow from them and the clock. A revoked code
// is revoked whatever else is true of it, which is what the person did last.
export function codeState(code: RegistrationCode, now: number): CodeState {
  if (code.revoked) return "revoked";
  if (code.expires_at !== undefined && Date.parse(code.expires_at) <= now) return "expired";
  if (code.max_uses !== undefined && code.uses >= code.max_uses) return "used";
  return "active";
}

const maxNote = 100;
const maxUses = 100_000;

type Words = { noteInvalid: string; usesInvalid: string; expiresInvalid: string };

const usesInRange = (limit: string) => /^\d+$/.test(limit) && Number(limit) >= 1 && Number(limit) <= maxUses;

// An expiry that was typed must be a time that has not passed.
const expiryInvalid = (typed: string | undefined, instant: string | undefined) =>
  Boolean(typed) && (!instant || new Date(instant).getTime() <= Date.now());

// readCodeCreate makes a request from the dialog's fields: an empty limit is unlimited, an empty expiry is never. The
// server checks the same bounds.
export function readCodeCreate(values: Record<string, string>, words: Words): CodeCreate | Problem {
  const note = (values.note ?? "").trim();
  if ([...note].length > maxNote) return { problem: words.noteInvalid };
  const limit = (values.max_uses ?? "").trim();
  if (limit !== "" && !usesInRange(limit)) return { problem: words.usesInvalid };
  const expires_at = toInstant(values.expires_at);
  if (expiryInvalid(values.expires_at, expires_at)) return { problem: words.expiresInvalid };
  return {
    note: note === "" ? undefined : note,
    max_uses: limit === "" ? undefined : Number(limit),
    expires_at,
  };
}
