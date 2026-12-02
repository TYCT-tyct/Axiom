// The invite code a link brought is kept in this browser for 30 days, so a visitor who registers later, without the
// link, still names who invited them (docs/domains/accounts.md「邀请关系」). Storage that is blocked or full keeps
// nothing: the page then works from the link alone.

const key = "axiom.invite";
const keptFor = 30 * 24 * 60 * 60 * 1000;

type Kept = { code: string; at: number };

// keepInvite remembers code from now; an empty code forgets the one kept.
export function keepInvite(code: string, now = Date.now()) {
  try {
    if (code) localStorage.setItem(key, JSON.stringify({ code, at: now } satisfies Kept));
    else localStorage.removeItem(key);
  } catch {
    // nothing kept: the link's code still fills the form this time
  }
}

// keptInvite is the code kept within the last 30 days, or empty.
export function keptInvite(now = Date.now()): string {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Kept> | null;
    if (typeof kept?.code === "string" && typeof kept.at === "number" && now - kept.at < keptFor) return kept.code;
    localStorage.removeItem(key);
  } catch {
    // unreadable or blocked: as if none was kept
  }
  return "";
}
