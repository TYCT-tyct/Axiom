import type { AdminSchemas } from "@axiom/api";

type SupplierType = AdminSchemas["SupplierType"];

// The three ways in that 添加上游账号 starts from (the design's three cards), each a slice of the registry's types: a
// relay is signed in to; a custom API is a type with no price entry, whose address and keys a person gives; the rest
// (official and domestic vendors, cloud platforms) are the 云厂商.
export const ways = ["relay", "custom", "cloud"] as const;
export type Way = (typeof ways)[number];

export const wayOf = (type: Pick<SupplierType, "mode" | "entries">): Way =>
  type.mode === "relay" ? "relay" : type.mode === "direct" && type.entries.length === 0 ? "custom" : "cloud";

// What a pasted piece of connection info says (the design's 「有现成的连接信息可以整段贴进来」): the address's origin
// (scheme and host, the path dropped, as the address box takes it) and the keys, from a bare address and keys, or from
// a curl command's URL and its Authorization: Bearer or x-api-key header. Nothing found is said as nothing.
export function readConnection(text: string): { origin?: string; keys: string[] } {
  const url = text.match(/https:\/\/[^\s'"\\]+/i)?.[0];
  let origin: string | undefined;
  if (url) {
    try {
      origin = new URL(url).origin;
    } catch {
      origin = undefined;
    }
  }
  const headers = [...text.matchAll(/(?:authorization:\s*bearer|x-api-key:)\s*([^\s'"\\]+)/gi)].map((m) => m[1] ?? "");
  const bare = text
    .split(/\s+/)
    .filter((word) => /^(sk|ak|key)-[A-Za-z0-9_\-.]{8,}$/.test(word))
    .filter((word) => !headers.includes(word));
  const keys = [...new Set([...headers, ...bare].filter(Boolean))];
  return origin ? { origin, keys } : { keys };
}

// The tokens pasted for the groups being taken in, one a line as 「分组名 空格 令牌」: each picked group's token, the
// picked groups no line names (missing), and the lines that name no picked group (unknown).
export function pastedTokens(text: string, picked: readonly string[]) {
  const tokens = new Map<string, string>();
  const unknown: string[] = [];
  for (const line of text.split("\n")) {
    const [name, token] = line.trim().split(/\s+/, 2);
    if (!name) continue;
    if (picked.includes(name) && token) tokens.set(name, token);
    else unknown.push(name);
  }
  return { tokens, missing: picked.filter((name) => !tokens.has(name)), unknown };
}
