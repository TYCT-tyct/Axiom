// The messages each page of an app can show, for the Chinese faces cut per page (text.ts): each module the app's router
// loads lazily is a page, which can show the keys the code it runs names, plus those of the shell every page of the app
// runs in (the entry and what it imports eagerly). Naming a key in code is what showing it takes, so a page cannot show
// a message outside its selection, short of a key assembled from pieces no literal spells; the selection is wider where
// a literal happens to match a key it does not show, which costs bytes, never a missing glyph. Packages are followed
// into their source through their package.json exports; anything outside the workspace is not.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";

const web = join(import.meta.dirname, "..", "..");

const workspacePackages = new Map(
  readdirSync(join(web, "packages")).map((dir) => {
    const pkg = JSON.parse(readFileSync(join(web, "packages", dir, "package.json"), "utf8"));
    return [pkg.name as string, { dir: join(web, "packages", dir), exports: pkg.exports as Record<string, string> }];
  }),
);
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

// exported finds what a package exports at a subpath as Node does: the exact entry, or else the pattern ("./x/*.zh")
// with the longest part before its "*", then the longest key, whose two parts the subpath starts and ends with.
export function exported(exports: Record<string, string>, key: string) {
  if (exports[key]) return exports[key];
  const fits = Object.entries(exports)
    .map(([pattern, target]) => ({ pattern, target, star: pattern.indexOf("*") }))
    .filter(({ pattern, star }) => {
      const [before, after] = [pattern.slice(0, star), pattern.slice(star + 1)];
      return star >= 0 && key.startsWith(before) && key.endsWith(after) && key.length > before.length + after.length;
    })
    .sort((a, b) => b.star - a.star || b.pattern.length - a.pattern.length);
  const best = fits[0];
  return best?.target.replace("*", key.slice(best.star, key.length - (best.pattern.length - best.star - 1)));
}

function resolveImport(from: string, specifier: string) {
  if (specifier.startsWith(".")) {
    const base = join(dirname(from), specifier);
    return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((ext) => base + ext).find(isFile);
  }
  const [, name = "", sub = ""] = /^(@[^/]+\/[^/]+)(\/.*)?$/.exec(specifier) ?? [];
  const pkg = workspacePackages.get(name);
  const target = pkg && exported(pkg.exports, `.${sub}`);
  return pkg && target && /\.tsx?$/.test(target) && isFile(join(pkg.dir, target)) ? join(pkg.dir, target) : undefined;
}

// A module's string literals, and what it takes from others: an import names the exports it uses ("*" for all of them,
// none for a module run for its effects), a re-export forwards one name, and only what is used is followed, as the
// bundler drops the rest of a package's index. Type-only imports and exports run nothing and are skipped.
type Edge = { target: string; names: string[] };
type Module = { literals: string[]; imports: Edge[]; reexports: Map<string, Edge>; stars: string[]; lazy: string[] };
const parsed = new Map<string, Module>();

function importedNames(clause: ts.ImportClause | undefined) {
  const bindings = clause?.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) {
    return ["*"];
  }
  const named = bindings
    ? bindings.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text)
    : [];
  return clause?.name ? ["default", ...named] : named;
}

function addExport(module: Module, node: ts.ExportDeclaration, target: string) {
  const clause = node.exportClause;
  if (!clause || ts.isNamespaceExport(clause)) {
    module.stars.push(target);
    return;
  }
  for (const e of clause.elements.filter((e) => !e.isTypeOnly)) {
    module.reexports.set(e.name.text, { target, names: [(e.propertyName ?? e.name).text] });
  }
}

function addDeclaration(module: Module, node: ts.ImportDeclaration | ts.ExportDeclaration, target: string) {
  if (ts.isImportDeclaration(node)) {
    node.importClause?.isTypeOnly || module.imports.push({ target, names: importedNames(node.importClause) });
  } else if (!node.isTypeOnly) {
    addExport(module, node, target);
  }
}

function parse(file: string): Module {
  const cached = parsed.get(file);
  if (cached) {
    return cached;
  }
  const module: Module = { literals: [], imports: [], reexports: new Map(), stars: [], lazy: [] };
  const target = (specifier: ts.Node | undefined) =>
    specifier && ts.isStringLiteral(specifier) ? resolveImport(file, specifier.text) : undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const to = target(node.moduleSpecifier);
      to && addDeclaration(module, node, to);
      return;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const to = target(node.arguments[0]);
      to && module.lazy.push(to);
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) {
      module.literals.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest));
  parsed.set(file, module);
  return module;
}

type Walk = { lazy: boolean; seen: Set<string>; ran: Set<string> };

// forwarded returns where a module sends the uses of one of its names: its re-export of it, or else its star exports.
function forwarded(module: Module, name: string): Edge[] {
  if (name === "*") {
    return [...module.reexports.values(), ...module.stars.map((target) => ({ target, names: ["*"] }))];
  }
  const edge = module.reexports.get(name);
  return edge ? [edge] : module.stars.map((target) => ({ target, names: [name] }));
}

// run adds the modules that run when a module's names are used: its own, what they import, and with lazy also what
// they load later.
function run(file: string, names: string[], walk: Walk) {
  const module = parse(file);
  if (!walk.ran.has(file)) {
    walk.ran.add(file);
    const later = walk.lazy ? module.lazy.map((target) => ({ target, names: [] })) : [];
    for (const edge of [...module.imports, ...later]) {
      run(edge.target, edge.names, walk);
    }
  }
  for (const name of names.filter((name) => !walk.seen.has(`${file}#${name}`))) {
    walk.seen.add(`${file}#${name}`);
    for (const edge of forwarded(module, name)) {
      run(edge.target, edge.names, walk);
    }
  }
  return walk.ran;
}

const literalsOf = (files: Iterable<string>) => [...files].flatMap((file) => parse(file).literals);

// fileText is the text of a module's string literals: a generated region writes some of its words straight into its
// markup ({"sk-ax-7f3c••••"}), where no message file holds them. Control characters (a newline in a template) draw no
// glyph.
export const fileText = (file: string) =>
  parse(file)
    .literals.join("")
    .replace(/\p{Cc}/gu, "");

// routeLiterals returns an app's pages ("console/pages/keys") with the modules each runs and the string literals in
// them, the shell's included.
export function routeLiterals(app: string, entry: string) {
  const walk = { lazy: false, seen: new Set<string>(), ran: new Set<string>() };
  const shell = run(join(web, entry), [], walk);
  const pages = new Map<string, { literals: Set<string>; files: Set<string> }>();
  // a page is the app's own module; an effect the shell asks for early (packages/fx, the sea of a page held on screen) is
  // not one, and the page that shows it counts its glyphs among its own
  const own = join(web, app, "src") + sep;
  const asked = [...shell].flatMap((file) => parse(file).lazy).filter((page) => page.startsWith(own));
  // the language catalogs the entry asks for as it starts are part of the shell, not pages
  const catalogs = asked.filter((page) => page.startsWith(`${own}locales${sep}`));
  for (const catalog of catalogs) {
    run(catalog, [], walk);
  }
  const lazy = asked.filter((page) => !catalogs.includes(page));
  for (const page of [...new Set(lazy)].sort()) {
    const ran = run(page, ["default"], { lazy: true, seen: new Set(), ran: new Set() });
    const name = relative(join(web, app, "src"), page).replace(/\.tsx?$/, "");
    const files = new Set([...shell, ...ran]);
    pages.set(`${app}/${name}`, { literals: new Set(literalsOf(files)), files });
  }
  return pages;
}

// moduleLiterals returns the modules a page module runs, now and later, and the string literals in them: a page that is
// its own document (the website's models page) and not a route of an app's shell.
export function moduleLiterals(file: string) {
  const files = run(join(web, file), ["*"], { lazy: true, seen: new Set(), ran: new Set() });
  return { literals: new Set(literalsOf(files)), files };
}

// names tells whether code naming these literals can show a key: a literal that is the key (or its plural forms' base),
// or that the key sits under when the literal has a dot ("settings.mail", which code completes as `${prefix}.save`) or
// is a template literal's fixed start ("codes."). A bare word is the key itself only: queries are named ["balance"],
// which is no reason to load every message under balance.
export function names(literals: Set<string>, key: string) {
  const base = key.replace(/_(zero|one|two|few|many|other)$/, "");
  if (literals.has(base)) {
    return true;
  }
  for (let at = base.lastIndexOf("."); at > 0; at = base.lastIndexOf(".", at - 1)) {
    const parent = base.slice(0, at);
    if (literals.has(`${parent}.`) || (parent.includes(".") && literals.has(parent))) {
      return true;
    }
  }
  return false;
}
