import type { Region } from "../../packages/boards/regions.ts";
import { mapBlocks } from "../css-text.ts";

type CSSBlock = { selector: string; body: string };

// Keep declaration bytes, including strings and data URLs; only selectors and grouping rules are rewritten.
export function cssBlocks(css: string): CSSBlock[] {
  const result: CSSBlock[] = [];
  mapBlocks(css, (prelude, body) => {
    result.push({ selector: prelude.replace(/\/\*[\s\S]*?\*\//g, "").trim(), body });
    return "";
  });
  return result;
}

function selectors(source: string): string[] {
  const result: string[] = [];
  let start = 0;
  let depth = 0;
  const tokens = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[()[\],]/g;
  for (const token of source.matchAll(tokens)) {
    if (token[0] === "(" || token[0] === "[") depth++;
    if (token[0] === ")" || token[0] === "]") depth--;
    if (token[0] === "," && depth === 0) {
      result.push(source.slice(start, token.index).trim());
      start = token.index + 1;
    }
  }
  return [...result, source.slice(start).trim()];
}

// The run-time states a region declares (Region.states): classes an engine or script toggles (on, wh-lit) and attributes it
// sets (data-tab). Their rules are kept, as the markup does not carry them as cut: each state stands for any element in
// its place (:is(*)), so a compound that is only the state (.host .on) keeps its place, and a function around it
// (:has(.on)) stays valid.
const stateless = (selector: string, states: readonly string[]) =>
  states.reduce((text, name) => {
    const escaped = name.replace(/[-\\^$*+?.()|[\]{}]/g, "\\$&");
    return /^(data|aria)-/.test(name)
      ? text.replace(new RegExp(`\\[${escaped}(?:[~|^$*]?=(?:"[^"]*"|'[^']*'|[^\\]]*))?\\]`, "g"), ":is(*)")
      : text.replace(new RegExp(`\\.${escaped}(?![\\w-])`, "g"), ":is(*)");
  }, selector);

// potential widens a selector to what it can match once the page runs; keepNot leaves :not() as written, for a selector
// tried on stand-ins (insertedBy) rather than on the cut markup.
function potential(selector: string, states: readonly string[], keepNot = false) {
  const widened = stateless(selector, states)
    .replace(/::[\w-]+(?:\([^)]*\))?/g, ":is(*)")
    .replace(/:(?:hover|active|focus-visible|focus-within|focus|visited|checked|disabled|enabled)\b/g, ":is(*)")
    // The board is cut as its markup first stands: the page's language and the states engines and components set at
    // run time (the data-* the Site engines set, aria-expanded="true") are not in it yet, so their rules are kept
    // regardless. Only those: widening further copies rules into regions that never match them.
    .replace(/:lang\([^()]*\)/g, "")
    // the one class an engine adds itself: prefs.js marks the language row the arrow keys are on
    .replace(/(\.lp li)\.act(?![\w-])/g, "$1")
    .replace(/\[data-(?:open|enter|eff|on|t)(?:[~|^$*]?=(?:"[^"]*"|'[^']*'|[^\]]*))?\]/g, ":is(*)")
    .replace(/\[(aria-[\w-]+)[~|^$*]?=(?:"[^"]*"|'[^']*'|[^\]]*)\]/g, "[$1]")
    // a state inside :has() (.card:has(.on)): the descendant that gets it is not in the cut markup either
    .replace(/:has\((?:[^()]|\([^()]*\))*:is\(\*\)(?:[^()]|\([^()]*\))*\)/g, ":is(*)");
  return keepNot ? widened : widened.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ":is(*)");
}

// scoped ties a rule to the region: its subject carries the region's scope class, or, for markup an engine inserts at
// run time (an SVG fetched and parsed into place), whose nodes carry no scope class of their own, sits inside an
// element that does. :where contributes no specificity; original classes also allow ancestors from another region.
export function scoped(selector: string, inside = false) {
  const at = selector.indexOf("::");
  const subject = at < 0 ? selector : selector.slice(0, at);
  const pseudo = at < 0 ? "" : selector.slice(at);
  return `:global(${subject}):where(.scope${inside ? " *" : ""})${pseudo}`;
}

// A selector's compounds and the combinators between them, at the top level (not inside brackets or functions).
function compounds(selector: string) {
  const parts: string[] = [];
  const between: string[] = [];
  let depth = 0;
  let start = 0;
  for (const token of selector.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[()[\]]|\s*[>+~]\s*|\s+/g)) {
    if (token[0] === "(" || token[0] === "[") depth++;
    else if (token[0] === ")" || token[0] === "]") depth--;
    else if (!depth && /^\s*[>+~]?\s*$/.test(token[0]) && token.index > start) {
      parts.push(selector.slice(start, token.index));
      between.push(token[0].trim() || " ");
      start = token.index + token[0].length;
    }
  }
  return { parts: [...parts, selector.slice(start)], between };
}

const joined = (parts: string[], between: string[]) =>
  parts.reduce(
    (text, part, k) => (k ? `${text}${between[k - 1] === " " ? " " : ` ${between[k - 1]} `}${part}` : part),
    "",
  );

// An element a compound describes, to try a rule on: its type (an SVG group when it names none), its top-level classes
// and attributes, and the first class of each :is() or :where() in it.
function standIn(document: Document, compound: string) {
  const element = document.createElement(/^[a-z][\w-]*/i.exec(compound)?.[0] ?? "g");
  const top = compound.replace(/\((?:[^()]|\([^()]*\))*\)/g, "()");
  for (const name of requiredClasses(top)) element.classList.add(name);
  for (const inner of compound.matchAll(/:(?:is|where)\(\s*\.([\w-]+)/g)) element.classList.add(inner[1] as string);
  for (const [, name, value] of top.matchAll(/\[([\w-]+)(?:[~|^$*]?=["']?([^"'\]]*)["']?)?\]/g))
    element.setAttribute(name as string, value ?? "");
  return element;
}

// insertedBy tells a selector that can match the markup an engine inserts at the region's insertion point
// (Region.inserted: the element it goes into and the classes it carries). The rule is tried on stand-ins for its last
// compounds, put inside that element: they must name only inserted classes at their top level and at least one in all
// (:is() included), or only element types when they start right inside it (.fig svg). Trying the whole selector keeps
// its ancestors and its :not() honest, so a rule for a part of the board the region does not have, or one that excludes
// the place the markup goes (:not(.under *)), is not kept, whatever the engine inserts.
function insertedBy(inserted: Region["inserted"], elements: Set<Element>, states: readonly string[]) {
  if (!inserted) return () => false;
  const into = [...elements].filter((element) => element.matches(inserted.into));
  if (!into.length) throw new Error(`inserted.into ${inserted.into} matches nothing in the region`);
  const carried = (name: string) => inserted.classes.includes(name);
  const fits = (container: Element, parts: string[], between: string[], selector: string) => {
    let parent = container;
    for (const [k, part] of parts.entries()) {
      if (k > 0 && between[k - 1] !== " " && between[k - 1] !== ">") return false;
      parent = parent.appendChild(standIn(container.ownerDocument, part));
    }
    const leaf = parent;
    try {
      return leaf.matches(selector);
    } finally {
      container.querySelector(":scope > :last-child")?.remove();
    }
  };
  // the compounds from i on can be the inserted markup: "typed" when they name only element types, which must start
  // right inside the insertion point
  const insertable = (right: string[]) => {
    const named = right.flatMap((part) => [...part.matchAll(/\.([\w-]+)/g)].map((match) => match[1] as string));
    if (right.some((part) => requiredClasses(part).some((name) => !carried(name)))) return undefined;
    const typed = named.length === 0 && right.every((part) => /^[a-z][\w-]*$/i.test(part));
    return typed || named.some(carried) ? { typed } : undefined;
  };
  const tries = (selector: string) => {
    const { parts, between } = compounds(selector);
    for (let i = 1; i < parts.length; i++) {
      if (between[i - 1] !== " " && between[i - 1] !== ">") continue;
      const right = parts.slice(i);
      const fit = insertable(right);
      if (!fit) continue;
      const left = joined(parts.slice(0, i), between);
      const placed = into.filter((element) => !fit.typed || element.matches(left));
      if (placed.some((container) => fits(container, right, between.slice(i), selector))) return true;
    }
    return false;
  };
  return (selector: string) => {
    const tried = potential(selector, states, true);
    try {
      return tries(tried);
    } catch (error) {
      throw new Error(`region CSS selector ${selector} became ${tried}`, { cause: error });
    }
  };
}

function subject(selector: string) {
  let depth = 0;
  let start = 0;
  for (const token of selector.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[()[\]\s>+~]/g)) {
    if (token[0] === "(" || token[0] === "[") depth++;
    else if (token[0] === ")" || token[0] === "]") depth--;
    else if (!depth && /^[\s>+~]$/.test(token[0])) start = token.index + 1;
  }
  return selector.slice(start);
}

function matcher(elements: Set<Element>, states: readonly string[]) {
  const index = new Map<string, Element[]>();
  const available = new Set<string>();
  for (const element of elements) {
    const keys = [element.localName, ...[...element.classList].map((name) => `.${name}`)];
    for (const key of keys) {
      const list = index.get(key) ?? [];
      list.push(element);
      index.set(key, list);
    }
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement)
      for (const name of ancestor.classList) available.add(name);
  }
  return (selector: string) => {
    const { test, required, keys } = prepared(selector, states);
    if (required.some((name) => !available.has(name))) return false;
    const candidates = keys.map((key) => index.get(key) ?? []).sort((a, b) => a.length - b.length)[0] ?? [...elements];
    try {
      return candidates.some((element) => element.matches(test));
    } catch (error) {
      throw new Error(`region CSS selector ${selector} became ${test}`, { cause: error });
    }
  };
}

// prepared is what matching needs of a selector, worked out once per selector and set of states: the admin's sheet tries
// the same selectors against hundreds of views (scripts/boards/admin-sheet.ts), and the rewriting is most of the cost.
const preparations = new Map<string, { test: string; required: string[]; keys: string[] }>();
function prepared(selector: string, states: readonly string[]) {
  const key = `${states.join(" ")}\n${selector}`;
  let found = preparations.get(key);
  if (!found) {
    const test = potential(selector, states);
    const direct = subject(test).match(/^(?:[\w-]+|\*)?(?:\.[\w-]+)*/)?.[0] ?? "";
    found = {
      test,
      required: /[+~]/.test(test) ? [] : requiredClasses(test),
      keys: direct.match(/^[\w-]+|\.[\w-]+/g) ?? [],
    };
    preparations.set(key, found);
  }
  return found;
}

function requiredClasses(selector: string) {
  let depth = 0;
  const classes: string[] = [];
  for (const token of selector.matchAll(/\[[^\]]*\]|[()]|\.([\w-]+)/g)) {
    if (token[0] === "(") depth++;
    else if (token[0] === ")") depth--;
    else if (!depth && token[1]) classes.push(token[1]);
  }
  return classes;
}

function selectBlocks(
  blocks: CSSBlock[],
  matches: (selector: string) => boolean,
  isInserted: (selector: string) => boolean,
): string {
  return blocks
    .map(({ selector, body }) => {
      if (selector.startsWith("@keyframes")) return `${selector}{${body}}`;
      if (selector.startsWith("@")) {
        const inner = selectBlocks(cssBlocks(body), matches, isInserted);
        return inner ? `${selector}{${inner}}` : "";
      }
      // a selector applies to the region's own elements, to run-time markup inside it, or to both (a class the cut
      // markup and the inserted markup share), each with its own scope
      const kept = selectors(selector).flatMap((one) => [
        ...(matches(one) ? [scoped(one)] : []),
        ...(isInserted(one) ? [scoped(one, true)] : []),
      ]);
      return kept.length ? `${kept.join(",")}{${body}}` : "";
    })
    .join("\n");
}

// scopedSheet scopes a plain-CSS rule to the AxApp board container using :where() so specificity and cascade stay
// identical to the original board stylesheet; selectors already anchored under .ov need no extra wrapper.
function scopedSheet(selector: string, scope = ".board.ax.ov") {
  if (/^(\.ov(?![\w-])|@container )/.test(selector)) return selector;
  const at = selector.indexOf("::");
  const subject = at < 0 ? selector : selector.slice(0, at);
  const pseudo = at < 0 ? "" : selector.slice(at);
  return `${subject}:where(${scope}, ${scope} *)${pseudo}`;
}

// uniqueSelectors collects every selector string in a stylesheet once, so many regions can mark matches in one pass.
export function uniqueSelectors(css: string): string[] {
  const found = new Set<string>();
  const walk = (blocks: CSSBlock[]) => {
    for (const { selector, body } of blocks) {
      if (selector.startsWith("@keyframes")) continue;
      if (selector.startsWith("@")) walk(cssBlocks(body));
      else for (const one of selectors(selector)) found.add(one);
    }
  };
  walk(cssBlocks(css));
  return [...found];
}

// collectMatched marks every selector in `candidates` that this region's cut markup or inserted markup can match.
export function collectMatched(
  candidates: readonly string[],
  kept: Set<string>,
  elements: Set<Element>,
  inserted?: Region["inserted"],
  states: readonly string[] = [],
) {
  const matches = matcher(elements, states);
  const isInserted = insertedBy(inserted, elements, states);
  for (const one of candidates) {
    if (!kept.has(one) && (matches(one) || isInserted(one))) kept.add(one);
  }
}

function selectSheetBlocks(blocks: CSSBlock[], matches: (selector: string) => boolean, scope: string): string {
  return blocks
    .map(({ selector, body }) => {
      if (selector.startsWith("@keyframes")) return `${selector}{${body}}`;
      if (selector.startsWith("@")) {
        const inner = selectSheetBlocks(cssBlocks(body), matches, scope);
        return inner ? `${selector}{${inner}}` : "";
      }
      const kept = selectors(selector)
        .filter(matches)
        .map((one) => scopedSheet(one, scope));
      return kept.length ? `${kept.join(",")}{${body}}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

// sharedRegionCSS emits one stylesheet for a board family: the union of every selector its regions keep, in the
// board's original order, plus deduplicated manifest overrides, in `@layer board` above `@layer base`.
export function sharedRegionCSS(
  css: string,
  kept: ReadonlySet<string>,
  added: readonly [string, string][] = [],
  scope = ".board.ax.ov",
): string {
  const selected = selectSheetBlocks(cssBlocks(css), (one) => kept.has(one), scope);
  const overrides = added.map(([selector, body]) => `${scopedSheet(selector, scope)}{${body}}`);
  const withoutFrames = `${selected.replace(/@keyframes[\s\S]*?\}\s*\}/g, "")}\n${overrides.join("\n")}`;
  const blocks = cssBlocks(selected).filter(({ selector }) => {
    const name = selector.match(/^@keyframes\s+(\S+)/)?.[1];
    return !name || new RegExp(`\\b${name}\\b`).test(withoutFrames);
  });
  const body = [...blocks.map(({ selector, body }) => `${selector}{${body}}`), ...overrides].join("\n");
  return `@layer base, board;\n@layer board {\n${body}\n}`;
}

// regionCSS is the board's rules that can match the region: those its cut markup matches, those that can match the
// markup an engine puts into its insertion point at run time (`inserted`), and those that only the run-time `states`
// (classes and attributes a script sets) keep from matching.
export function regionCSS(
  css: string,
  elements: Set<Element>,
  inserted?: Region["inserted"],
  states: readonly string[] = [],
): string {
  const selected = selectBlocks(cssBlocks(css), matcher(elements, states), insertedBy(inserted, elements, states));
  const withoutFrames = selected.replace(/@keyframes[\s\S]*?\}\s*\}/g, "");
  return cssBlocks(selected)
    .filter(({ selector }) => {
      const name = selector.match(/^@keyframes\s+(\S+)/)?.[1];
      return !name || new RegExp(`\\b${name}\\b`).test(withoutFrames);
    })
    .map(({ selector, body }) => `${selector}{${body}}`)
    .join("\n");
}
