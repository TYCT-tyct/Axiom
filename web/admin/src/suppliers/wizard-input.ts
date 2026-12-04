import type { AdminSchemas } from "@axiom/api";

type SupplierType = AdminSchemas["SupplierType"];

// The three ways in that 添加上游账号 starts from (the design's three cards), each a slice of the registry's types: a
// relay is signed in to; a custom API is a type with no price entry, whose address and keys a person gives; the rest
// (official and domestic vendors, cloud platforms) are the 云厂商.
export const ways = ["relay", "custom", "cloud"] as const;
export type Way = (typeof ways)[number];

export const wayOf = (type: Pick<SupplierType, "mode" | "entries">): Way =>
  type.mode === "relay" ? "relay" : type.mode === "direct" && type.entries.length === 0 ? "custom" : "cloud";

// What a pasted piece of connection info says (the design's 「有现成的连接信息可以整段贴进来」), or why it cannot be
// read. The keys go to the address the person confirms, so the address must be the one the keys were for:
// - a curl command is read against a whitelist (readCurl), and anything outside it refuses the whole paste: an option
//   can send the request elsewhere (--proxy, --connect-to, --resolve, -K), so a command whose target is in any doubt
//   fills nothing;
// - anything else is an address and keys: at most one https address, and keys as the words that look like keys.
// The origin is the address's scheme and host (the address box takes no path).
export type Connection = { origin?: string; keys: string[] } | { problem: "curl" | "ambiguous" | "nothing" };

// The curl options a pasted request may hold, by whether they take a value. Only a header's value is read (for a key);
// the others are taken as harmless and skipped. A value-less short option may be grouped (-sSL).
const withValue = new Set([
  "-H",
  "--header",
  "-X",
  "--request",
  "-d",
  "--data",
  "--data-raw",
  "--data-binary",
  "--json",
  "--url",
]);
const valueLess = new Set(["--compressed"]);
const shortFlags = /^-[sSL]+$/;

// The words of a command line as a shell splits them: single quotes literal, double quotes with backslash escapes, a
// backslash outside quotes escaping the next character (a line ending in one is joined). An unclosed quote is no
// command (undefined).
// One piece of a word: a single-quoted run, a double-quoted run (its backslashes escaping), an escaped character, or
// plain characters.
const piece = /'([^']*)'|"((?:\\.|[^"\\])*)"|\\([\s\S])|([^\s'"\\]+)/y;

function words(line: string): string[] | undefined {
  const text = line.replace(/\\\r?\n/g, " ");
  const out: string[] = [];
  let at = 0;
  while (at < text.length) {
    if (/\s/.test(text[at] ?? "")) {
      at += 1;
      continue;
    }
    let word = "";
    while (at < text.length && !/\s/.test(text[at] ?? "")) {
      piece.lastIndex = at;
      const match = piece.exec(text);
      if (!match) return undefined;
      word += match[1] ?? match[2]?.replace(/\\(.)/g, "$1") ?? match[3] ?? match[4] ?? "";
      at = piece.lastIndex;
    }
    out.push(word);
  }
  return out;
}

const httpsOrigin = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
};

// The key a header carries: an Authorization: Bearer or an x-api-key header's value.
const authOf = (header: string) => {
  const key = /^(?:authorization:\s*bearer|x-api-key:)\s*(\S+)$/i.exec(header)?.[1];
  return key ? [key] : [];
};

// A curl command read against the whitelist: the curl word, exactly one target (a positional http(s) URL, or --url's
// value), the options of withValue with their values, and the value-less ones. Anything else, or a target that is not
// https, refuses it.
function readCurl(text: string): Connection {
  const parts = words(text);
  if (!parts || parts[0] !== "curl") return { problem: "curl" };
  const read = { targets: [] as string[], keys: [] as string[] };
  for (let at = 1; at < parts.length; at += 1) {
    const next = takeArg(parts, at, read);
    if (next === undefined) return { problem: "curl" };
    at = next;
  }
  const origin = read.targets.length === 1 ? httpsOrigin(read.targets[0] ?? "") : undefined;
  return origin ? { origin, keys: [...new Set(read.keys)] } : { problem: "curl" };
}

// One argument of a curl command (at), into what the command says: a whitelisted option and its value, a target, or a
// value-less flag. Answers where the argument ends, or nothing for one outside the whitelist.
function takeArg(parts: readonly string[], at: number, into: { targets: string[]; keys: string[] }) {
  const part = parts[at] ?? "";
  if (withValue.has(part)) {
    const value = parts[at + 1];
    if (value === undefined) return undefined;
    if (part === "--url") into.targets.push(value);
    if (part === "-H" || part === "--header") into.keys.push(...authOf(value));
    return at + 1;
  }
  if (/^https?:\/\//i.test(part)) into.targets.push(part);
  else if (!valueLess.has(part) && !shortFlags.test(part)) return undefined;
  return at;
}

export function readConnection(text: string): Connection {
  const commands = text.match(/(^|\s)curl\s/g)?.length ?? 0;
  if (commands > 1) return { problem: "curl" };
  if (commands === 1) return readCurl(text.trim());
  const origins = [...new Set((text.match(/https:\/\/[^\s'"]+/gi) ?? []).map(httpsOrigin))];
  if (origins.length > 1) return { problem: "ambiguous" };
  const keys = [...new Set(text.split(/\s+/).filter((word) => /^(sk|ak|key)-[A-Za-z0-9_\-.]{8,}$/.test(word)))];
  const origin = origins[0];
  if (!origin && keys.length === 0) return { problem: "nothing" };
  return origin ? { origin, keys } : { keys };
}

// What a line of pasted group tokens is wrong with, by its number (from 1).
export type TokenProblem =
  | { line: number; kind: "noToken" | "unknown" | "duplicate"; name: string }
  | { line: 0; kind: "sameName"; name: string };

// The tokens pasted for groups, one a line as 「分组名 令牌」: the token is the line's last word and the name is the
// rest, so a name may hold spaces. Every doubt stops the paste before anything is sent, by its line: a line with no
// token, a name no group taking a pasted token has, a group named twice, and two such groups of one name (which no
// line could tell apart). Names are compared with their spaces collapsed.
export function pastedTokens(text: string, names: readonly string[]) {
  const norm = (name: string) => name.trim().replace(/\s+/g, " ");
  const wanted = names.map(norm);
  const problems: TokenProblem[] = [];
  for (const name of new Set(wanted.filter((one, at) => wanted.indexOf(one) !== at))) {
    problems.push({ line: 0, kind: "sameName", name });
  }
  const tokens = new Map<string, string>();
  for (const [at, raw] of text.split("\n").entries()) {
    const parts = raw.trim().split(/\s+/).filter(Boolean);
    const line = at + 1;
    const name = parts.slice(0, -1).join(" ");
    if (parts.length === 0) continue;
    if (parts.length < 2) problems.push({ line, kind: "noToken", name: parts.join(" ") });
    else if (!wanted.includes(name)) problems.push({ line, kind: "unknown", name });
    else if (tokens.has(name)) problems.push({ line, kind: "duplicate", name });
    else tokens.set(name, parts.at(-1) ?? "");
  }
  return { tokens, missing: wanted.filter((name) => !tokens.has(name)), problems };
}
