// The motion scale as a check (docs/frontend.md「动效」): the durations and curves of a transition or an animation come
// from the tokens in packages/ui/src/css/tokens.css (var(--d-*), var(--ease-*)) or from @axiom/ui's `motion`, never from
// a literal, so a new 250ms ease-out cannot come in. There is no baseline: the count is zero except in the files below.
// Generated board stylesheets are read too, as they are what the pages load.

import ts from "typescript";
import { splitTop } from "./css-text.ts";

type Found = { path: string; line: number; message: string };

const tokenFiles = new Set(["packages/ui/src/css/tokens.css", "packages/ui/src/motion.ts"]);
// The one place the spring and the 450ms release are used.
const springFile = "packages/ui/src/components/action-button.module.css";

// Scripts (stylesheets are all read) whose motion is the choreography of one piece of art, hand-timed and mostly 600ms
// or more: the sea, the story, the tiles between pages, the language switch. Each entry has the reason it stays out.
export const allowed: Record<string, string> = {
  "packages/boards/src/":
    "the boards' design engines and demo scripts are the designer's JavaScript, which cannot read the tokens; their sea, story, login and egg timing stays as designed",
  "packages/fx/src/crossing.ts": "the flight of the shared parts between two pages, hand-timed",
  "packages/ui/src/rewrite.ts": "the language switch's write-in over the page, hand-timed",
  "site/src/home/whale.ts": "the whale's dive, tied to the sea's own clock",
};
const isAllowed = (path: string) =>
  Object.keys(allowed).some((entry) => path === entry || (entry.endsWith("/") && path.startsWith(entry)));

const lineOf = (text: string, pos: number) => text.slice(0, pos).split("\n").length;
const blank = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

const timeToken = /^-?(?:\d*\.)?\d+m?s$/;
// --tx-* are whole transitions the tokens file composes of the others (--tx-colour: a hover's colour change, --tx-appear: opacity and transform arriving).
const motionVar = /^var\(--(?:d|ease|tx)-[a-z-]+\)$/;
// --life is a countdown's own length (a toast's bar runs as long as the toast stays), set from script.
const durationVar = /^var\(--(?:d-[a-z]+|life)\)$/;
const curveWords = /^(?:ease|ease-in|ease-out|ease-in-out)$/;

const props = /(?:^|[;{}\s])((?:-webkit-)?(?:transition|animation)(?:-duration|-timing-function)?)\s*:\s*([^;{}]+)/g;

function durationProblem(token: string): string | undefined {
  if (durationVar.test(token)) return undefined;
  if (/^var\(/.test(token)) return `${token} is not a motion token (var(--d-press|hover|base|slow|release))`;
  if (!timeToken.test(token)) return undefined;
  const ms = token.endsWith("ms") ? Number.parseFloat(token) : Number.parseFloat(token) * 1000;
  if (ms <= 1) return undefined;
  if (ms >= 600) return undefined;
  return `duration ${token} is not on the scale; use var(--d-press|hover|base|slow|release)`;
}

function curveProblem(token: string, loop: boolean): string | undefined {
  if (motionVar.test(token)) return undefined;
  if (/^var\(--ease/.test(token)) return `${token} is not a motion token (var(--ease-in-water|out-water|tide|spring))`;
  if (curveWords.test(token) || token.startsWith("cubic-bezier(")) {
    return `curve ${token} is not on the scale; use var(--ease-in-water), var(--ease-out-water) or var(--ease-tide)`;
  }
  if (token === "linear" && !loop) return "linear is for loops and progress (animation); a transition moves on a curve";
  return undefined;
}

const maybe = (problem: string | undefined) => (problem ? [problem] : []);

function declarationProblems(property: string, value: string): string[] {
  const name = property.replace(/^-webkit-/, "");
  const loop = name.startsWith("animation");
  const problems: string[] = [];
  for (const item of splitTop(value.replace(/\s*!important/, ""), /,/)) {
    const tokens = splitTop(item, /\s/);
    // In a shorthand the first time is the duration and a later one the delay, which is not a duration.
    const first = tokens.findIndex((t) => timeToken.test(t) || /^var\(--d-/.test(t));
    const durations = name.endsWith("-duration")
      ? tokens
      : name.endsWith("-timing-function")
        ? []
        : tokens.slice(first, first + 1);
    problems.push(...durations.flatMap((t) => maybe(durationProblem(t))));
    const long = durations.some(
      (t) => timeToken.test(t) && Number.parseFloat(t) * (t.endsWith("ms") ? 1 : 1000) >= 600,
    );
    if (!name.endsWith("-duration")) {
      problems.push(...tokens.flatMap((t) => maybe(curveProblem(t, loop || long))));
      problems.push(
        ...tokens
          .filter((t) => /^var\(--/.test(t) && !motionVar.test(t) && !/^var\(--ease/.test(t))
          .map((t) => `${t} is not a motion token`),
      );
    }
  }
  return [...new Set(problems)];
}

const tokensCss = "packages/ui/src/css/tokens.css";
const tokenUse = /var\(--((?:d|ease|tx)-[a-z-]+)\)/g;

// The motion tokens a stylesheet reads that the tokens file does not define: a var() to nothing makes its whole
// declaration invalid, so the motion silently stops.
function undefinedTokens(path: string, text: string, defined: ReadonlySet<string>): Found[] {
  return [...text.matchAll(tokenUse)]
    .filter((m) => !defined.has(m[1] ?? ""))
    .map((m) => ({ path, line: lineOf(text, m.index ?? 0), message: `${m[0]} is not defined in tokens.css` }));
}

// Every page entry that can show a board's stylesheet loads the tokens, or the board's var(--ease-*) reads nothing.
const entries = /^(?:(?:site|console|admin)\/src\/main\.css|packages\/boards\/demo\/main\.tsx)$/;

function cssFindings(path: string, raw: string, defined?: ReadonlySet<string>): Found[] {
  if (tokenFiles.has(path)) return [];
  const text = blank(raw);
  const found: Found[] = defined ? undefinedTokens(path, text, defined) : [];
  for (const m of text.matchAll(props)) {
    const [, property = "", value = ""] = m;
    const at = lineOf(text, (m.index ?? 0) + m[0].indexOf(property));
    for (const message of declarationProblems(property, value)) found.push({ path, line: at, message });
  }
  if (path !== springFile) {
    for (const m of text.matchAll(/var\(--(?:ease-spring|d-release)\)/g)) {
      found.push({
        path,
        line: lineOf(text, m.index ?? 0),
        message: `${m[0]}: only a button's release springs (action-button.module.css)`,
      });
    }
  }
  return found;
}

const durationNames = /^(?:duration|transitionDuration|animationDuration)$/;
const curveNames = /^(?:easing|transition|animation|transitionTimingFunction|animationTimingFunction)$/;
// A time written into a string, or a curve keyword or function: what the tokens stand for.
const literalMotion = /\d\s*m?s\b|\bease\b|ease-(?:in|out)|cubic-bezier\(/;

// The text of the string literals in a node, a template's pieces without its holes, so `${motion.ms.base}ms` is clean.
function literalTexts(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
  const out: string[] = [];
  ts.forEachChild(node, (child) => {
    out.push(...literalTexts(child));
  });
  return out;
}

// A duration of 600ms or more belongs to the sea or the story; a shorter one is read from motion.ms.
function literalDuration(node: ts.Expression): boolean {
  return ts.isNumericLiteral(node) && Number(node.text) > 1 && Number(node.text) < 600;
}

// The name a value is assigned to: { duration: x } or el.style.transition = x.
function assigned(node: ts.Node): { name: string; value: ts.Expression } | undefined {
  if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
    return { name: node.name.text, value: node.initializer };
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return ts.isPropertyAccessExpression(node.left) ? { name: node.left.name.text, value: node.right } : undefined;
  }
  return undefined;
}

function scriptFindings(path: string, text: string): Found[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found: Found[] = [];
  const add = (node: ts.Node, message: string) =>
    found.push({ path, line: lineOf(text, node.getStart(source)), message });
  const visit = (node: ts.Node) => {
    const to = assigned(node);
    const literal =
      to &&
      ((durationNames.test(to.name) && literalDuration(to.value)) ||
        (curveNames.test(to.name) && literalTexts(to.value).some((t) => literalMotion.test(t))));
    if (to && literal) add(node, `${to.name} written as a literal; use motion.ms / motion.ease from @axiom/ui`);
    else if (ts.isStringLiteralLike(node) && node.text.includes("cubic-bezier(")) {
      add(node, "a curve written as a literal; use motion.ease");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const isTest = (path: string) => /\.(test|spec)\.[jt]sx?$/.test(path);
const isProductScript = (path: string) =>
  /\.[cm]?[jt]sx?$/.test(path) && /^(site|console|admin|packages\/[^/]+)\/src\//.test(path);

// motionFindings reads every stylesheet and script under the apps and packages, as "path:line: message".
export function motionFindings(files: Record<string, string>): string[] {
  const css = files[tokensCss];
  const defined = css ? new Set([...css.matchAll(/(?<=^|[;{\s])--([\w-]+)\s*:/g)].map((m) => m[1] ?? "")) : undefined;
  return Object.entries(files)
    .filter(([path]) => !isTest(path))
    .flatMap(([path, text]): Found[] => {
      if (css && entries.test(path) && !text.includes("tokens.css")) {
        return [{ path, line: 1, message: "an entry that can show board CSS must load tokens.css" }];
      }
      if (path.endsWith(".css")) return cssFindings(path, text, defined);
      return isProductScript(path) && !tokenFiles.has(path) && !isAllowed(path) ? scriptFindings(path, text) : [];
    })
    .map(({ path, line, message }) => `${path}:${line}: motion: ${message}`);
}
