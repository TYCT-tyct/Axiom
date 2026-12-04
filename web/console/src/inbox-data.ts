import type { Schemas } from "@axiom/api";
import type { TFunction } from "i18next";
import { zh } from "./locales/inbox";

export type Notice = Schemas["InboxNotice"];

// The notices a list is drawn with in the loading look, read so they draw no unread mark.
export const loadingNotices: Notice[] = ["low_balance", "top_up", "factor_changed"].map((kind, at) => ({
  id: `loading-${at}`,
  source: "",
  kind,
  value: "10000000000",
  at: "2026-01-01T00:00:00Z",
  read_at: "2026-01-01T00:00:00Z",
}));

// Where a kind's notice leads: the page a person acts on it from, and the words of the link. A kind not listed has no
// page, and is still shown.
const leads = {
  low_balance: { to: "/balance", link: "balance" },
  top_up: { to: "/balance", link: "balance" },
  factor_changed: { to: "/security", link: "security" },
  new_location: { to: "/security", link: "security" },
  spend_anomaly: { to: "/calls", link: "calls" },
  key_expiring: { to: "/keys", link: "keys" },
  key_leaked: { to: "/keys", link: "keys" },
} as const;

export function leadOf(kind: string) {
  return (leads as Record<string, { to: "/balance" | "/security" | "/calls" | "/keys"; link: keyof typeof zh.link }>)[
    kind
  ];
}

const titled = new Set<string>(Object.keys(zh.kind));
type TitledKind = keyof typeof zh.kind;

const isTitled = (kind: string): kind is TitledKind => titled.has(kind);

// A kind the console has no title for is shown by its own name, so a kind added later appears without a change here.
export function kindTitle(t: TFunction, kind: string): string {
  if (isTitled(kind)) return t(`inbox.kind.${kind}`);
  const spaced = kind.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// The kinds whose number is an amount, in billionths of the site's currency; the others' numbers mean something else.
const moneyKinds = new Set(["low_balance", "top_up", "spend_anomaly"]);

type Formats = {
  money: (amount: { amount: string; currency: string }) => string;
  dateTimeMinute: (at: Date) => string;
};

// A key notice's detail is the key's name and last four characters, one to a line, and for a leak where it was found.
function keyFacts(t: TFunction, notice: Notice, formats: Formats): string {
  const [name = "", last4 = "", found = ""] = (notice.detail ?? "").split("\n");
  const facts = [name ? t("inbox.detail.key", { name, last4 }) : ""];
  const expiry = Number(notice.value);
  if (notice.kind === "key_expiring" && expiry > 0) {
    facts.push(t("inbox.detail.expires", { date: formats.dateTimeMinute(new Date(expiry * 1000)) }));
  }
  return [...facts, found].filter(Boolean).join(" · ");
}

// The line under a notice's title: its amount, version or one fact in words, whichever the kind carries.
export function noticeFacts(
  t: TFunction,
  notice: Notice,
  formats: Formats,
  currency: string | undefined,
  language: string,
): string {
  if (moneyKinds.has(notice.kind) && notice.value !== "0" && currency) {
    return formats.money({ amount: notice.value, currency });
  }
  if (notice.kind === "key_expiring" || notice.kind === "key_leaked") return keyFacts(t, notice, formats);
  if (notice.kind === "factor_changed") return t("inbox.detail.version", { version: notice.value });
  if (notice.kind === "new_location") {
    const place = language.startsWith("zh") ? notice.location?.zh : notice.location?.en;
    return t("inbox.detail.place", { place: place || t("inbox.detail.unknownPlace") });
  }
  if (!notice.detail) return "";
  if (notice.kind === "site_payment_changed") return t("inbox.detail.site", { detail: notice.detail });
  return notice.detail;
}

// The most a count shows before it says "99+"; the server stops counting there.
const countCap = 99;

export const shownCount = (n: number, more: string) => (n > countCap ? more : String(n));
