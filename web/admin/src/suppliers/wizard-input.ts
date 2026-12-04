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
// - a curl command is read as a command: its target is its one URL argument (positional, or --url), never an address
//   inside a header or a body; its keys are the Authorization: Bearer and x-api-key headers' values. A text with more
//   than one curl, or a curl with no single https target, is refused;
// - anything else is an address and keys: at most one https address, and keys as the words that look like keys.
// The origin is the address's scheme and host (the address box takes no path).
export type Connection = { origin?: string; keys: string[] } | { problem: "ambiguous" | "nothing" };

// Options of curl that take a value: their value is not the target.
const valued = new Set([
  "-H",
  "--header",
  "-d",
  "--data",
  "--data-raw",
  "--data-binary",
  "-X",
  "--request",
  "-u",
  "--user",
  "-o",
  "--output",
  "-A",
  "--user-agent",
  "-e",
  "--referer",
  "-b",
  "--cookie",
]);

// The words of a command line, quotes taken as the shell takes them and a line ending in a backslash joined.
function words(line: string) {
  return [...line.replace(/\\\r?\n/g, " ").matchAll(/'([^']*)'|"((?:\\.|[^"\\])*)"|(\S+)/g)].map(
    (match) => match[1] ?? (match[2] !== undefined ? match[2].replace(/\\(.)/g, "$1") : (match[3] ?? "")),
  );
}

const httpsOrigin = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
};

// A curl command's targets (its positional arguments and --url's value) and the keys its headers carry; the value of an
// option that takes one is never a target.
function curlArgs(parts: readonly string[]) {
  const targets: string[] = [];
  const keys: string[] = [];
  for (let at = 1; at < parts.length; at += 1) {
    const part = parts[at] ?? "";
    const value = parts[at + 1] ?? "";
    if (part === "--url" || valued.has(part)) {
      if (part === "--url") targets.push(value);
      if (part === "-H" || part === "--header") keys.push(...authOf(value));
      at += 1;
    } else if (!part.startsWith("-")) {
      targets.push(part);
    }
  }
  return { targets, keys };
}

// The key a header carries: an Authorization: Bearer or an x-api-key header's value.
const authOf = (header: string) => {
  const key = /^(?:authorization:\s*bearer|x-api-key:)\s*(\S+)$/i.exec(header)?.[1];
  return key ? [key] : [];
};

function readCurl(text: string): Connection {
  const { targets, keys } = curlArgs(words(text));
  const origins = [...new Set(targets.map(httpsOrigin))];
  const origin = origins[0];
  if (origins.length !== 1 || !origin) return { problem: "ambiguous" };
  return { origin, keys: [...new Set(keys)] };
}

export function readConnection(text: string): Connection {
  const commands = text.match(/(^|\s)curl\s/g)?.length ?? 0;
  if (commands > 1) return { problem: "ambiguous" };
  if (commands === 1) return readCurl(text.slice(text.search(/(^|\s)curl\s/)).trim());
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

// What a refused probe says (detectSupplier's 422, cmd/axiom/admin_errors_suppliers.go): the site did not answer, the
// outbound client refuses the address, or the system was recognised in a release that cannot be connected (whose
// message names it). Only that last is the unsupported answer; anything else is the server's own words.
export function detectRefusalOf(message: string | undefined) {
  if (message === "the site did not answer") return "unreachable" as const;
  if (message === "the outbound client refuses that address") return "refused" as const;
  if (message && / is not supported yet: Axiom connects /.test(message)) return "unsupported" as const;
  return undefined;
}
