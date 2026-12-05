import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import i18next, { type TFunction } from "i18next";
import { expect, it } from "vitest";
import { alertTitle } from "./dashboard-todo";
import en from "./locales/en/dashboard";
import zh from "./locales/zh/dashboard";

// Every alert kind the Go program raises has words on the dashboard (todo.alerts in dashboard.ts) in both languages, or
// the to-do shows its code. The kinds are read from the program's source: a signal literal's Kind (alert.Signal{Kind:
// …}) and the kind argument of a sink's Raise, RaiseOnce and Resolve, written as a string or a constant. A kind
// computed at run time is listed below by its site with every value it can take, so a new kind, or a new computed
// site, fails here until it has words.

const repo = join(import.meta.dirname, "../../..");

// The kinds a site computes, by its file and the expression there.
const computed: Record<string, string[]> = {
  "internal/quality/alerts.go kind": [
    "endpoint_still_down",
    "endpoint_removed",
    "endpoint_restored",
    "owned_endpoint_removed",
    "endpoint_offline",
  ],
  "internal/suppliers/sync_alerts.go kind": ["suppliers.login_expired", "suppliers.sync_attention"],
  "internal/catalog/pages.go kind": ["catalog.page_changed", "catalog.page_failed", "catalog.page_overdue"],
  "internal/billing/publication.go kind": ["billing.price.review"],
  "internal/payments/signals.go k.kind": ["payments.verify_failed", "payments.query_failed", "payments.rate_limited"],
};

function goFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return goFiles(path);
    return entry.name.endsWith(".go") && !entry.name.endsWith("_test.go") ? [path] : [];
  });
}

// The index of the quote that closes the Go string opening at `at` (an interpreted "…" with escapes, or a raw `…`).
function stringEnd(text: string, at: number) {
  const quote = text[at];
  let end = at + 1;
  while (end < text.length && text[end] !== quote) end += quote === '"' && text[end] === "\\" ? 2 : 1;
  return end;
}

const isQuote = (c: string | undefined) => c === '"' || c === "`";

// How a character moves the bracket depth, for brackets of any kind.
const depthStep = (c: string | undefined) => ("([{".includes(c ?? " ") ? 1 : ")]}".includes(c ?? " ") ? -1 : 0);

// The text after `from` up to the bracket that closes the one just before it, strings skipped.
function enclosed(text: string, from: number) {
  let depth = 1;
  let at = from;
  for (; at < text.length && depth > 0; at++) {
    if (isQuote(text[at])) at = stringEnd(text, at);
    else depth += depthStep(text[at]);
  }
  return text.slice(from, at - 1);
}

// The top-level, comma-separated parts of a call's arguments or a literal's fields.
function parts(text: string) {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < text.length; at++) {
    if (isQuote(text[at])) at = stringEnd(text, at);
    else if (text[at] === "," && depth === 0) {
      out.push(text.slice(start, at).trim());
      start = at + 1;
    } else depth += depthStep(text[at]);
  }
  out.push(text.slice(start).trim());
  return out.filter(Boolean);
}

const files = [...goFiles(join(repo, "internal")), ...goFiles(join(repo, "cmd"))].filter(
  (file) => !relative(repo, file).startsWith("internal/platform/alert/"),
);
const sources = files.map((file) => ({ path: relative(repo, file), text: readFileSync(file, "utf8") }));

// The program's string constants, by name (const X = "…", and the names in a const ( … ) block).
function constantsOf(text: string) {
  const blocks = [...text.matchAll(/^const \(([\s\S]*?)^\)/gm)].map((block) => block[1] ?? "");
  const singles = [...text.matchAll(/^const (\w+[^\n]*)$/gm)].map((line) => line[1] ?? "");
  return [...blocks, ...singles]
    .join("\n")
    .split("\n")
    .map((line) => line.match(/^\s*(\w+)\s*(?:string\s*)?=\s*"([^"]*)"/))
    .filter((found) => found?.[1])
    .map((found) => [found?.[1] ?? "", found?.[2] ?? ""] as const);
}
const constants = new Map(sources.flatMap(({ text }) => constantsOf(text)));

// The Kind of each signal literal (alert.Signal{…}) in a file.
function signalKinds(text: string) {
  return [...text.matchAll(/alert\.Signal\{/g)]
    .map((match) => parts(enclosed(text, (match.index ?? 0) + match[0].length)).find((f) => f.startsWith("Kind:")))
    .flatMap((field) => (field ? [field.slice("Kind:".length).trim()] : []));
}

// The kind argument of each Raise, RaiseOnce (whose first argument is the source) and Resolve in a file.
function callKinds(text: string) {
  return [...text.matchAll(/\.(Raise|RaiseOnce|Resolve)\(/g)]
    .map((match) => parts(enclosed(text, (match.index ?? 0) + match[0].length))[match[1] === "RaiseOnce" ? 1 : 0])
    .flatMap((expr) => (expr ? [expr] : []));
}

// Every place a kind is given, as "<file> <expression>", and the kind when it is written as a string or a constant.
const sites = sources.flatMap(({ path, text }) =>
  [...signalKinds(text), ...callKinds(text)].map((expr) => ({
    site: `${path} ${expr}`,
    written: expr.match(/^"([^"]*)"$/)?.[1] ?? constants.get(expr.replace(/^\w+\./, "")),
  })),
);

function raisedKinds() {
  const written = sites.flatMap((one) => (one.written === undefined ? [] : [one.written]));
  const others = sites.filter((one) => one.written === undefined).map((one) => one.site);
  const listed = others.flatMap((site) => computed[site] ?? []);
  return {
    kinds: [...new Set([...written, ...listed])].sort(),
    unlisted: others.filter((site) => !computed[site]),
    stale: Object.keys(computed).filter((site) => !others.includes(site)),
  };
}

it("reads every kind the program raises, and every computed one is listed", () => {
  const { kinds, unlisted, stale } = raisedKinds();
  expect(unlisted, "a kind computed at run time: list its values in `computed`").toEqual([]);
  expect(stale, "a computed site that is gone").toEqual([]);
  expect(kinds).toContain("suppliers.low_balance");
  expect(kinds).toContain("model_unavailable");
  expect(kinds.length).toBeGreaterThan(40);
});

it.each(["zh", "en"] as const)("every alert kind the program raises reads as words in %s", async (language) => {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: language,
    resources: { zh: { dashboard: zh }, en: { dashboard: en } },
    defaultNS: "dashboard",
  });
  const words = {
    t: i18n.t as unknown as TFunction<"dashboard">,
    hour: () => "",
    number: String,
    has: (key: string) => i18n.exists(key),
  };
  const supplier = "0193b8f0-0000-7000-8000-000000000001";
  const unread = raisedKinds().kinds.filter((kind) => {
    const title = alertTitle({ kind, key: supplier }, new Map([[supplier, "Relay A"]]), words);
    return title.includes(kind) || /todo\.|\{\{|undefined/.test(title);
  });
  expect(unread).toEqual([]);
});
