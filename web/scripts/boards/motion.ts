// The designer's stylesheets time almost everything 250ms ease-out. The product's motion scale (docs/frontend.md
// 「动效」: three curves, five durations) is applied here, as the stylesheets are converted, so a board imported again
// comes out on the scale without the design being edited. Each declaration is read for what it does: a colour change
// is a hover (120), a thing appearing arrives (200, or 320 for a dialog or drawer), a thing that hides with a delayed
// `visibility` leaves (120), a size or place that changes is a tide (200). Values the design chose on purpose, a loop
// or an animation of 600ms or more (a highlight, the sea, the story), keep their length and only take a curve.

const arrive = "var(--ease-in-water)";
const leave = "var(--ease-out-water)";
const tide = "var(--ease-tide)";
const hover = "var(--d-hover)";
const base = "var(--d-base)";
const slow = "var(--d-slow)";
const press = "var(--d-press)";

const colourProps = new Set([
  "color",
  "background",
  "background-color",
  "border-color",
  "outline-color",
  "text-decoration-color",
  "fill",
  "stroke",
  "box-shadow",
  "caret-color",
]);
// What changes a thing's place or size: the in-place move that takes the tide curve.
const moveProps =
  /^(left|right|top|bottom|width|height|min-height|max-height|padding[\w-]*|margin[\w-]*|gap|translate|rotate|scale|flex[\w-]*|grid-template[\w-]*|stroke-dash\w+|inset[\w-]*)$/;
// Animations that bring a dialog, a drawer or a sheet in.
const sheets = new Set(["nkIn", "nkUp", "ppSide", "lgIn", "lgUp", "lgFade", "lgFade2"]);
// The status dot breathes once in 3s (POLISH.md); other loops keep their own pace.
const breathing = new Set(["qlv"]);

const time = /^-?(?:\d*\.)?\d+m?s$/;
const keywordCurve = /^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/;
const isCurve = (token: string) =>
  keywordCurve.test(token) ||
  /^(?:cubic-bezier|steps)\(/.test(token) ||
  /^var\(--(?:ease|easeB)\)$/.test(token) ||
  /^var\(--ease-[a-z-]+\)$/.test(token);
const fills = new Set([
  "none",
  "forwards",
  "backwards",
  "both",
  "infinite",
  "alternate",
  "alternate-reverse",
  "reverse",
  "normal",
]);

const ms = (token: string) => (token.endsWith("ms") ? Number.parseFloat(token) : Number.parseFloat(token) * 1000);

function splitTop(text: string, separator: RegExp) {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    depth += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (depth === 0 && separator.test(c)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, text.slice(start)].map((part) => part.trim()).filter(Boolean);
}

// A transition's duration written as a time or one of the old scale's variables: `var(--dur)` is the 250ms.
const duration = (token: string): number | undefined =>
  time.test(token) ? ms(token) : token === "var(--dur)" ? 250 : undefined;
const isDuration = (token: string) => duration(token) !== undefined;

// What the declarations of one rule say about the rule: a press is a rule for :active, a hover one for :hover/:focus.
// An .out rule is the state a thing is put in to leave: 200 for a dialog, a drawer and their scrim, 120 for the rest.
type Context = { press: boolean; hover: boolean; out?: typeof hover | typeof base };
const contextOf = (selector: string): Context => ({
  press: /:active\b/.test(selector),
  hover: /:(?:hover|focus-visible|focus-within|focus)\b/.test(selector),
  out: /\.out\b/.test(selector) ? (/nkdlg|nkscrim|qdr|drawer|dlg/.test(selector) ? base : hover) : undefined,
});

// The length and curve of an item that is not a long one: how it leaves, how it is pressed, how it hovers, how it moves.
function settle(property: string, siblings: string[], context: Context, leaving: boolean): [string, string] {
  if (leaving || context.out) return [context.out ?? hover, leave];
  if (context.press) return [press, arrive];
  if (colourProps.has(property) || (context.hover && !moveProps.test(property))) return [hover, arrive];
  const moves = moveProps.test(property) || (property === "transform" && !siblings.includes("opacity"));
  return [base, moves ? tide : arrive];
}

// `visibility 0s linear 250ms` holds the element until its leave is over; that wait is the leave's length.
const hold = (leaving: boolean, context: Context) =>
  leaving ? `visibility 0s ${context.out ?? hover}` : "visibility 0s";

// A long transition (the sea's glass) keeps its length and takes a curve; the rest are put on the scale.
const longCurve = (given: string) => (given === "linear" ? given : /in-out/.test(given) ? tide : arrive);

function transitionItem(item: string, siblings: string[], context: Context, leaving: boolean): string {
  const tokens = splitTop(item, /\s/);
  const at = tokens.findIndex(isDuration);
  if (at < 0 || tokens[0] === "none") return item;
  const property = tokens.slice(0, at).find((t) => !isCurve(t)) ?? "all";
  if (property === "visibility") return hold(leaving, context);
  const delay = tokens.slice(at + 1).find(isDuration);
  const long = (duration(tokens[at] ?? "") ?? 0) >= 600;
  const [length, curve] = long
    ? [tokens[at], longCurve(tokens.find(isCurve) ?? "ease-out")]
    : settle(property, siblings, context, leaving);
  return `${property} ${length} ${curve}${delay ? ` ${delay}` : ""}`;
}

function transition(value: string, context: Context): string {
  const important = /\s*!important$/.exec(value)?.[0] ?? "";
  const items = splitTop(value.replace(/\s*!important$/, ""), /,/);
  if (items.length === 1 && /^(none|initial|inherit|unset)$/.test(items[0] ?? "")) return value;
  const properties = items.map((item) => splitTop(item, /\s/).find((t) => !isCurve(t) && !isDuration(t)) ?? "all");
  const leaving = items.some((item) => {
    const tokens = splitTop(item, /\s/);
    const at = tokens.findIndex(isDuration);
    return tokens[0] === "visibility" && tokens.slice(at + 1).some((t) => isDuration(t) && ms(t) > 0);
  });
  return items.map((item) => transitionItem(item, properties, context, leaving)).join(",") + important;
}

// How long an animation runs: a status dot breathes in 3s, a sheet comes in over 320, anything else short over 200;
// loops and animations of 600ms or more keep their own length.
function animationLength(name: string, given: string, ms: number, looping: boolean): string {
  if (breathing.has(name)) return "3s";
  if (looping || ms >= 600) return given;
  return sheets.has(name) ? slow : base;
}

// A loop or a curve that goes both ways tides; a linear one or a stepped one stays; the rest arrive.
function animationCurve(given: string, looping: boolean): string {
  if (given === "linear" || /^(steps|step-)/.test(given)) return given;
  return /in-out/.test(given) || looping ? tide : arrive;
}

function animationItem(item: string): string {
  const tokens = splitTop(item, /\s/);
  const at = tokens.findIndex(isDuration);
  if (at < 0) return item;
  const name = tokens.find((t) => !isDuration(t) && !isCurve(t) && !fills.has(t) && !/^\d+$/.test(t)) ?? "";
  const looping = tokens.includes("infinite");
  const curveAt = tokens.findIndex(isCurve);
  const curve = animationCurve(tokens[curveAt] ?? "ease", looping);
  const out = [...tokens];
  out[at] = animationLength(name, tokens[at] ?? "", duration(tokens[at] ?? "") ?? 0, looping);
  if (curveAt >= 0) out[curveAt] = curve;
  else out.splice(at + 1, 0, curve);
  return out.join(" ");
}

function animation(value: string): string {
  const important = /\s*!important$/.exec(value)?.[0] ?? "";
  const items = splitTop(value.replace(/\s*!important$/, ""), /,/);
  return items.map(animationItem).join(",") + important;
}

function curveOnly(value: string): string {
  return splitTop(value, /,/)
    .map((curve) =>
      /^(ease|ease-out|var\(--ease(?:B)?\))$/.test(curve) ? arrive : /in-out/.test(curve) ? tide : curve,
    )
    .join(",");
}

// A duration written alone: off (0, 1ms) and the long ones stay, any other is the base length.
function lone(value: string): string {
  const [length = ""] = value.split(/\s/);
  const known = duration(length);
  return known === undefined || known <= 1 || known >= 600 ? value : value.replace(length, base);
}

function declarations(body: string, selector: string): string {
  const context = contextOf(selector);
  return body.replace(
    /((?:^|[;{\s])(?:-webkit-)?)(transition|animation|transition-timing-function|animation-timing-function|transition-duration|animation-duration)(\s*:\s*)([^;}]*)/g,
    (_, lead: string, property: string, colon: string, value: string) => {
      const next =
        property === "transition"
          ? transition(value.trim(), context)
          : property === "animation"
            ? animation(value.trim())
            : property.endsWith("-duration")
              ? lone(value.trim())
              : curveOnly(value.trim());
      return `${lead}${property}${colon}${next}`;
    },
  );
}

const tokens = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{}]/g;

const inside = (name: string, body: string): string =>
  nesting.test(name) ? normalizeMotion(body) : verbatim.test(name) ? body : declarations(body, name);
const nesting = /^@(media|supports|container|layer|scope)\b/;
const verbatim = /^@(keyframes|font-face)/;

// normalizeMotion rewrites every transition and animation of a stylesheet onto the scale.
export function normalizeMotion(css: string): string {
  let out = "";
  let start = 0;
  let open = -1;
  let depth = 0;
  for (const token of css.matchAll(tokens)) {
    if (token[0] === "{") {
      if (depth++ === 0) open = token.index;
    } else if (token[0] === "}" && --depth === 0) {
      const prelude = css.slice(start, open);
      const body = css.slice(open + 1, token.index);
      const name = prelude.replace(/\/\*[\s\S]*?\*\//g, "").trim();
      out += `${prelude}{${inside(name, body)}}`;
      start = token.index + 1;
    }
  }
  return out + css.slice(start);
}

// The same for the engines' Web Animations: a control that fades in or out on 250ms ease-out (the sea floor link).
// Their longer, hand-timed moves (the sea, the story, the theme and language switches) stay as designed.
export function normalizeEngineMotion(js: string): string {
  return js.replaceAll(/duration: 250, easing: 'ease-out'/g, "duration: 200, easing: 'cubic-bezier(.16,1,.3,1)'");
}
