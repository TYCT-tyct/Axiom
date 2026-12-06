import { readdirSync } from "node:fs";
import { join } from "node:path";

// One file per page in manifest/, each exporting its regions as default: page cards running side by side each add their
// own file instead of editing one shared list. Selectors refer to the pinned design, never to generated JSX.
const manifest = join(import.meta.dirname, "manifest");
const files = readdirSync(manifest)
  .filter((file) => file.endsWith(".ts"))
  .sort();
export const regions: Region[] = (
  await Promise.all(files.map(async (file) => (await import(join(manifest, file))).default as Region[]))
).flat();

export type Region = {
  board: string;
  name: string;
  roots: string[];
  render?: {
    root: string;
    actions: ([string, ...unknown[]] | { click: string })[];
    props?: Record<string, string>;
    viewport?: { width: number; height: number };
    // The design's engine scripts the board needs before the cut, for markup an engine draws at run time (the Login
    // board's form, drawn by login-ui.js); they run under the paused clock the scene advances.
    engines?: string[];
    // A fragment is composed inside a page, so prove the retained drawing at its own elements.
    // Each selector names one element on both the artboard and the generated fragment.
    fragment?: { styles: Record<string, string[]>; values?: Record<string, string | boolean> };
  };
  page?: string;
  omit?: string[];
  children?: string;
  // Elements whose content the page supplies, by prop name, as children does for its own.
  slots?: Record<string, string>;
  // Content the page adds that the drawing leaves out, by prop name: placed before the first element each selector
  // names. Left out, it draws nothing.
  before?: Record<string, string>;
  repeats?: Record<string, string | { selector: string; appendChildren: true }>;
  text?: Record<string, string>;
  attributes?: Record<string, { selector: string; attribute: string }>;
  // What the product needs on an element that the drawing leaves out, by selector (a root included): another tag, where
  // "link" renders the router link the page passes as `link`; attributes set, whose values may hold {{holes}}; and
  // unless, a boolean hole that leaves the element out while true.
  elements?: Record<string, { tag?: string; set?: Record<string, string | null>; unless?: string }>;
  classes?: Record<string, string[]>;
  english?: Record<string, string>;
  // Markup an engine inserts into the region at run time (the connect screen's figure, an SVG fetched and parsed into
  // place): the element it goes into, and the classes it carries. The board's rules that can match it there are
  // kept.
  inserted?: { into: string; classes: string[] };
  // Classes and attributes a script or an engine sets at run time (on, wh-lit, data-tab): the board's rules that need
  // them are kept although the cut markup does not carry them yet.
  states?: string[];
  // Rules the product needs that the drawing leaves out, by selector, in the board's own terms (a field under another:
  // the board never stacks two); each is tied to the region as the board's rules are. A key that is a conditional
  // group (`@container ov (…)`) holds whole rules under `.ov`, the way the board writes its own; only a board family's
  // shared sheet takes one.
  css?: Record<string, string>;
};
