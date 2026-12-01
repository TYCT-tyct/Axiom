import { knownEmail } from "./mock-auth.ts";

// What the mocked server has mailed when a test starts. A reset link, by token the address it is for, works once for its
// person; a registration code, mailed on request, is the same for every address (console-api.ts).

// Reset links: one for the mocked user, and one for another person.
export const goodResetToken = "a".repeat(43);
export const otherResetToken = "b".repeat(43);
export const otherEmail = "someone.else@example.com";

// The registration code the mocked server mails, and an address nobody has an account at.
export const goodEmailCode = "246810";
export const newEmail = "new.person@example.com";

export const mailedLinks = () => ({
  resetLinks: new Map([
    [goodResetToken, knownEmail],
    [otherResetToken, otherEmail],
  ]),
  // the addresses a registration code was mailed to and no registration has spent
  sentCodes: new Set<string>(),
});
