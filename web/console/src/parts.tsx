import { useSession } from "@axiom/app";
import { useQuery } from "@tanstack/react-query";
import { displayNameQuery } from "./queries";

// A key's text is never shown again after it is made; the list shows where it starts and ends.
export const maskedKey = (key: { prefix: string; last4: string }) => `${key.prefix}…${key.last4}`;

// The letter an account's avatar shows and the name it is titled by: the display name's first character, else the email's.
export function initialGlyph(name: string, email: string): { glyph: string; title: string } {
  const source = (name.trim() || email.trim() || "?").trim();
  return {
    glyph: Array.from(source)[0]?.toUpperCase() ?? "?",
    title: name.trim() || email.trim(),
  };
}

// Who the bar's avatar and the account menu show. The letter is the display name's, as the profile page's avatar shows
// it, until the name is read (or where the node gives none) the email's.
export function useAccountUser() {
  const email = useSession().user.email;
  const name = useQuery(displayNameQuery).data;
  return {
    initial: initialGlyph(name?.available ? name.name : "", email).glyph,
    name: email.split("@")[0] ?? email,
    email,
  };
}

export { toInstant, toLocalInput } from "@axiom/app";
