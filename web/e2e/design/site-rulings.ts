import { both, inScene } from "./models-rulings.ts";
import type { Ruling } from "./rulings.ts";

// The frame the home page's screens below the first are seen in: the page's header has given way to the island, which the
// board, its engines off, does not do, the sea is the page's own, and the buttons' Chinese is drawn at 400 (§5.4).
const screenFrame: Omit<Ruling, "scene">[] = [
  {
    basis: "the header gives way to the island on the page once scrolled; the board's engines are off",
    ...both(".bar, .isl"),
  },
  {
    basis: "§8.2: engines are off on the board; the sea is tested by fx.spec.ts",
    wide: "fx.spec.ts: the sea plays behind every screen and draws a changing picture",
    page: { canvas: "canvas.sea" },
  },
  {
    basis: "the board's tour button is left out of the page: the page does not move the reader on its own",
    board: { selector: ".tour" },
  },
  // the header's buttons are the header's ruling above
  {
    basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
    ...both(".ho .btn:not(.bar .btn, .isl .btn)"),
    glyphs: true,
  },
];
const siteScreens = ["site connect", "site models screen", "site steps", "site trust", "site faq", "site bed"];

// The home page's screens: the frame each is seen in, and what each screen draws differently on purpose.
export const siteRulings: Ruling[] = [
  ...siteScreens.flatMap((scene) => screenFrame.map((ruling) => inScene(scene, ruling))),
  {
    scene: "site home",
    basis: "§8.2: engines are off on the board; the sea is tested by fx.spec.ts",
    wide: "fx.spec.ts: the sea plays behind every screen and draws a changing picture",
    page: { canvas: "canvas.sea" },
  },
  {
    scene: "site home",
    basis: "§8.2: engines are off on the board; the theme switch is tested by fx.spec.ts",
    board: { selector: ".bar .theme" },
    page: { selector: ".bar .theme" },
  },
  {
    scene: "site home",
    basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
    ...both(".ho .btn"),
    glyphs: true,
  },
  {
    scene: "site connect",
    basis: "the address is the site's own API address, not the board's example",
    ...both(".hfm1 .adr"),
  },
  {
    scene: "site connect",
    basis: "the call the card names is the one the script is on at that moment (fx-screens.spec.ts reads it)",
    ...both(".hfm1 .rcard .rc-m, .hfm1 .rcard .rc-p"),
  },
  {
    scene: "site connect",
    basis:
      "§8.2: the board's machine is drawn by its script; the page's by the fetched figure, both moving on their own",
    ...both(".hfm1 .fig, .hfm1 .wire > *"),
  },
  {
    scene: "site faq",
    basis:
      "docs/product.md「售卖形式」: the site shows no source labels, has no official-only switch and no price-change time",
    board: { selector: ".hfm5 .w1 .rt .tag, .hfm5 .w1 .rth > span:nth-child(2), .hfm5 .w1 .wf, .hfm5 .w5 .wf" },
    omitted: true,
  },
  {
    scene: "site faq",
    basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
    ...both(".hfm5 .qq"),
    glyphs: true,
  },
  {
    scene: "site faq",
    basis: "the address is the site's own API address, not the board's example",
    ...both(".hfm5 .w2 .ac"),
  },
  {
    scene: "site bed",
    basis: "the legal line is the site's credit for MiSans; the board's demo ICP numbers are not the site's",
    ...both(".hfm6 .legal"),
  },
  {
    scene: "site bed",
    basis:
      "docs/frontend.md「对比度令牌」: the chosen language and appearance carry a 3:1 control edge, where the board's hairline is 1.3:1",
    ...both(".hfm6 .seg .sg.on"),
  },
  {
    scene: "site bed",
    basis: "the address is the site's own API address, not the board's example",
    ...both(".hfm6 .pr2 .pv"),
  },
  {
    scene: "site bed",
    basis: "§8.2: engines are off on the board; the dune is drawn by script and tested by fx-screens.spec.ts",
    wide: "fx-screens.spec.ts: the sea bed draws its dune, with the site's name for the wordmark",
    board: { canvas: "canvas.art" },
    page: { canvas: "canvas.art" },
  },
  {
    scene: "site models screen",
    basis: "the models, routes, prices and figures are the site's own (mocked here), and 待定 where the API has none",
    ...both(".hfm2 .stats, .hfm2 .mrows, .hfm2 .pnl, .hfm2 .more, .hfm2 .leads"),
  },
  {
    scene: "site steps",
    basis: "a 1px baseline offset of the step badge and the text under it, in the line box of the inline-flex badge",
    ...both(".hfm3 .sx .st"),
  },
  {
    scene: "site trust",
    basis: "the ledger's times follow the clock the page's script starts at",
    ...both(".hfm4 .vis.v2 .lgh + .lg > span:first-child"),
    glyphs: true,
  },
  {
    scene: "site trust",
    basis:
      "the board, drawn without its script, holds only the ledger's newest line and no total; the page's script starts with the four lines and the month's total the board's script keeps (trust-script.ts, Site.dc.html M4)",
    page: { selector: ".hfm4 .vis.v2 .lg ~ .lg > span, .hfm4 .vis.v2 .vfoot > span" },
  },
];
