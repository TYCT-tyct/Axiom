// The two ways the style scripts read CSS text, shared so none is written twice.

// Splits at the separators outside parentheses and brackets: commas of a selector list, or of shadow layers.
export function splitTop(text: string, separator: RegExp) {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    depth += "([".includes(c) ? 1 : ")]".includes(c) ? -1 : 0;
    if (depth === 0 && separator.test(c)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, text.slice(start)].map((part) => part.trim()).filter(Boolean);
}

// Comments, strings and braces: what bounds a block, in text where a brace inside a string or comment is not one.
const bounds = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{}]/g;

// mapBlocks replaces each top-level block of a stylesheet: replace gets what stands before its opening brace (comments
// included) and what is inside the braces, and returns the text that takes the block's place. Text outside blocks stays.
export function mapBlocks(css: string, replace: (prelude: string, body: string) => string): string {
  let out = "";
  let start = 0;
  let open = 0;
  let depth = 0;
  for (const token of css.matchAll(bounds)) {
    if (token[0] === "{") {
      if (depth++ === 0) open = token.index;
    } else if (token[0] === "}" && --depth === 0) {
      out += replace(css.slice(start, open), css.slice(open + 1, token.index));
      start = token.index + 1;
    }
  }
  return out + css.slice(start);
}
