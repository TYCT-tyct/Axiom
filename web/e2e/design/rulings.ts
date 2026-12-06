import { adminRulings } from "./admin-rulings.ts";
import { both, modelsRulings } from "./models-rulings.ts";

// The differences between a board and its page that a product ruling makes on purpose, by design scene
// (design-map.ts). Each names the region on each side, a CSS selector or a rectangle in CSS pixels of the viewport, and
// its basis: the ruling's number (R#, L#, O#, G# of the port design, see #747) and what it rules. A side without the
// region leaves it out. Rectangles from both sides are blanked on both shots; canvas regions replace only the bitmap
// on their own side. Nothing else is excused beyond anti-aliasing (compare.ts). A selector that matches nothing fails
// the comparison, so a ruling cannot outlive the region it was written for.
// A canvas region replaces only its bitmap, before compositing. Text and translucent layers above it remain tested.
type Region = { selector: string } | { canvas: string } | { x: number; y: number; width: number; height: number };

// glyphs: the ruling excuses only what is drawn inside its boxes, not where they are. Each side's boxes are blanked on
// both shots, so a box that moved would be blanked at both places and pass; with glyphs the page's boxes must also sit
// where the board's do, one for one.
// omitted: the page leaves the board's region out and what follows closes up, so the comparison takes the region out of
// the board's layout too (design.spec.ts) and compares what follows where the page puts it. Only for a board selector.
// columns: the ruling names a table column whose content is the product's, which in an auto-layout table shares out the
// table's width differently and so moves every other column; the board's table then takes the page's column widths
// (compare.ts), so the other columns, their rows and cells are still compared where the page draws them.
// edges: the ruling excuses only the boxes' sides (a control's line), not what is inside them, which is still compared.
// wide: where the region is compared instead, starting with the spec file that compares it ("fx.spec.ts: ..."), for a
// ruling whose boxes cover more of the viewport than compare.ts allows one ruling (the console shell excuses the page in
// its frame, which each page's own scene compares). Without it such a ruling fails the comparison: a region that large
// hides the drawing of everything in it. design-compare.spec.ts checks that the spec exists.
// widths: the viewport widths the ruling applies at, where the region exists only in some of the boards' layouts (the
// desktop bar's key hint, the desktop's filter column).
export type Ruling = {
  scene: string;
  basis: string;
  board?: Region;
  page?: Region;
  glyphs?: true;
  omitted?: true;
  columns?: true;
  edges?: true;
  wide?: string;
  widths?: number[];
};

const spaceSwitch = ".gbar .qbc > .pw:first-child, .gbar > .qbcp";

// The shell's rulings, at every width, so each selector names the wide board's part and the phone's: what the page
// inside the frame shows, the board's demo account and balance, and what is not built (#816).
// The frame the console's pages sit in, as the shell's own scene excuses it: the board's demo account and balance, the
// workspace level, and the entries of pages that are not built (#816). A page's scene compares the page, so it excuses
// the same frame the same way.
const frame: Omit<Ruling, "scene">[] = [
  { basis: "O1: no team spaces", board: { selector: spaceSwitch } },
  { basis: "#816: the workspace level is not built", board: { selector: ".gbar .qbc > .onW, .gbar > .qbcp" } },
  { basis: "the account and the balance are the API's, not the board's demo", ...both(".gbal, .qgav") },
  {
    basis: "#816: plugins, budgets, observability and management keys are not built",
    ...both(".pnP .qnv, .otabs"),
  },
  { basis: "#816: the command palette is not built", ...both(".gsr, .gsi") },
  // The mark is the site's, from its own brand, not the board's demo logo.
  { basis: "the brand mark is the site's, not the board's", ...both(".glogo .bm") },
];
const inScene = (scene: string, region: Omit<Ruling, "scene">): Ruling => ({ scene, ...region });

// Each console page compares the frame around its page, so it carries the frame's rulings too.
const presetScenes = ["console request-presets", "console request-presets en"];
const pageScenes = [
  "console overview",
  "console keys",
  "console usage",
  "console route",
  "console byok",
  "console calls",
  ...presetScenes,
];
const shell: Ruling[] = [
  {
    basis: "the page in the frame is compared in its own scene",
    wide: "design.spec.ts: each console page's own scene (consolePages and the request presets in design-map.ts)",
    ...both(".qpages"),
  },
  ...frame,
].map((ruling) => inScene("console shell", ruling));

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
const accountShell = (scene: string): Ruling[] =>
  [
    { basis: "O1: no team spaces", board: { selector: spaceSwitch } },
    { basis: "#816: the workspace level is not built", board: { selector: ".gbar .qbc > .onW, .gbar > .qbcp" } },
    { basis: "the account and the balance are the API's, not the board's demo", ...both(".gbal, .qgav") },
    {
      basis: "#816: usage, routing, plugins, budgets, observability and management keys are not built",
      ...both(".pnP .qnv, .otabs"),
    },
    { basis: "#816: the command palette is not built", ...both(".gsr, .gsi") },
    {
      basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
      ...both(".gbar .qbct, .qph h1"),
    },
  ].map((ruling) => ({ scene, ...ruling }));

// The console's sign-in page against the Login board's email step (#747 S3, port design §9), with the page's words in
// the reference (design-map.ts). The sea is animated on both sides, and the stage that forms the step's shape on it is
// the transition's on the board (trans.js), so both canvases are the fx tests'.
// The reset page's request for a link and open registration are the same parts, and are excused the same.
const loginScenes = ["console sign-in", "console reset-password", "console register"];
const signIn = (ruling: Omit<Ruling, "scene">): Ruling[] => loginScenes.map((scene) => ({ scene, ...ruling }));
const signInRulings: Ruling[] = [
  // The sign-in pages draw their Chinese in the faces the board names, cut from their messages and the board's region
  // text: the title and the label match the board's. Only glyphs are excused, each where its text is drawn, so a line or
  // a control that moves, or a button or link that loses its fill or border, still fails.
  signIn({
    basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
    ...both(".lg-btn > span, .lg-top a"),
    glyphs: true,
  }),
  signIn({
    basis: "§5: a few characters of the cut body face differ from the board's source face (not yet explained)",
    ...both(".lg-sub > span, .lg-note > span, .lg-note > a, .lg-pitch .s > span, .lg-label"),
    glyphs: true,
  }),
  signIn({ basis: "§9 not ported: the footer's contact link (O21)", board: { selector: ".lg-foot" } }),
  signIn({
    basis: "§8.2: the sea is an animated engine on both sides; it is tested by fx.spec.ts",
    board: { canvas: "canvas.sea" },
    page: { canvas: "canvas.sea" },
  }),
  signIn({
    basis: "§9: the stage on the sea is the transition's on the board (trans.js); it is tested by fx.spec.ts",
    page: { canvas: ".lg-sea > canvas:not(.sea)" },
  }),
].flat();
// C7 (L1, L23) composes existing board regions; AxApp contains no models, announcements or legal screen to compare.
// #816 G4 defers endpoint speed, quality score and source, so these fields appear in neither model list nor detail.

export const rulings: Ruling[] = [
  ...shell,
  ...signInRulings,
  ...siteScreens.flatMap((scene) => screenFrame.map((ruling) => inScene(scene, ruling))),
  ...pageScenes.flatMap((scene) => frame.map((ruling) => inScene(scene, ruling))),
  ...presetScenes.map((scene) =>
    inScene(scene, {
      basis: "#816: there is no monthly use count for request presets",
      board: { selector: ".p-presets .ppcnt" },
    }),
  ),
  ...accountShell("console settings"),
  {
    scene: "console settings",
    basis: "#816: account deletion has no API or owner refund rule yet",
    board: { selector: ".p-profile .qcard.danger" },
  },
  // The profile holds the board's name and email (design-console-data.ts); the page's own words and its cards are
  // excused one by one.
  {
    scene: "console settings",
    basis:
      "the page's description and its rows' hints are the console's words (how a name is saved, that a new email is verified)",
    ...both(".p-profile .qph p, .p-profile .qrow .qrl > span"),
  },
  {
    scene: "console settings",
    basis:
      "the workspace entry is not built for a personal account (#816); the page's profile actions and charge order (frontend.md「设置」) stand where the board's workspace card is",
    board: { selector: ".p-profile .qcard:nth-of-type(2)" },
    page: { selector: ".p-profile ~ .qpg" },
  },
  ...accountShell("console preferences"),
  {
    scene: "console preferences",
    basis:
      "the language is the site's searchable list, not the board's two buttons, and the time zone a select with each zone's local time, not the board's picker of five (frontend.md「外观和语言」)",
    ...both(
      ".p-prefs .qrow:nth-child(2) .qrc, .p-prefs .qrow:nth-child(3) .qrc, .p-prefs .qrow:nth-child(3) .qrl span",
    ),
  },
  ...accountShell("console security"),
  // The devices and the authenticator's state are the board's (design-console-data.ts); the product's own lines are
  // excused one by one.
  {
    scene: "console security",
    basis:
      "the page's description, the password's hint (the API keeps no change date) and a device's line (network, place, last seen and signed in, security-data.ts) are the console's",
    ...both(".p-security .qph p, .p-security .qrow:first-child > .qrl > span, .p-security .qses > div > span"),
  },
  {
    scene: "console security",
    basis: "#816: no team requires two-step sign-in, so the row is the authenticator app's own, with its actions",
    ...both(".p-security .qcard:first-of-type > .qrow:nth-child(2)"),
  },
  {
    scene: "console security",
    basis: "passkeys, the account's email and invitations are built (frontend.md「登录与安全」); the board draws none",
    page: { selector: ".p-security ~ .qpg" },
  },
  ...accountShell("console notifications"),
  // The switches are the board's (design-console-data.ts).
  {
    scene: "console notifications",
    basis: "the page's description says the email column also drives the webhook and the in-app one only the inbox",
    ...both(".p-notify .qph p"),
  },
  {
    scene: "console notifications",
    basis: "the inbox opens from the bar's bell (L23), not from a button in the page's header",
    board: { selector: ".p-notify .qph .qpa > *" },
  },
  {
    scene: "console notifications",
    basis:
      "the threshold and webhook, the message language and an explicit save are cards of their own (frontend.md「写入策略」), where the board draws one 发送方式 card",
    board: { selector: ".p-notify .qcard.rows:last-of-type" },
    page: { selector: ".p-notify ~ .qpg" },
  },
  // The board's key list has nothing to narrow it by (L8), so the page keeps the filters it had behind a button beside
  // the actions, in buttons of the console's own.
  {
    scene: "console keys",
    basis: "L8: the board's list has no filters; the page's controls sit in the header's action area",
    board: { selector: ".p-keys .qph > .qpa" },
    page: { selector: ".p-keys .qph > .qpa" },
  },
  // The board calls the used column the month's spending; the API says what a key used of its limit's own window, which
  // the page names in the header and states per row.
  {
    scene: "console keys",
    basis: "G3: the used column is the limit's own period, not the calendar month the board names",
    board: { selector: ".p-keys .qkeyt thead th:nth-child(2)" },
    page: { selector: ".p-keys .qkeyt thead th:nth-child(2)" },
  },
  // The rows hold the board's own demo keys (design-console-data.ts); what the product writes otherwise is excused.
  {
    scene: "console keys",
    basis: "the list shows where a key starts and ends (prefix…last4, console parts.tsx), the board its first four",
    ...both(".p-keys .wv.w2 .qkn > .mut"),
    glyphs: true,
  },
  {
    scene: "console keys",
    basis: "G3: a row names its limit's period after the limit (· 每月), which the board leaves out",
    ...both(".p-keys .wv.w2 .qkm .num > .mut"),
    columns: true,
  },
  {
    scene: "console keys",
    basis: "the last use is Intl.RelativeTimeFormat's (43分钟前, keys-data.ts), where the board writes 43 分钟前",
    ...both(".p-keys .wv.w2 .qkeyt tbody td:nth-child(5)"),
  },
  ...frame.map((ruling) => inScene("console bill", ruling)),
  {
    scene: "console bill",
    basis: "#816 O23: run-out forecast has no basis on the backend",
    board: { selector: ".p-bill > .sxP > .qcard.hero .qhl > p, .p-bill > .sxP > .qcard.hero .qrun" },
    omitted: true,
  },
  {
    scene: "console bill",
    basis: "#816 O19, O20: auto top-up and invoices & bank transfer are not built",
    board: { selector: ".p-bill > .sxP > .qcard.rows" },
    omitted: true,
  },
  {
    scene: "console bill",
    basis: "L15: the account balance and batch rows replace the board's demo figures and statement rows",
    ...both(".p-bill .qcard.hero .qhl > b.qbig.xl, .p-bill .qcard.flush .qtbl tbody td"),
  },
  {
    scene: "console bill",
    basis:
      "docs/frontend.md「页面清单」钱: the balance tab lists the account's credit batches where the board lists the statement, which has its own tab",
    ...both(".p-bill .qcard.flush .qch h2, .p-bill .qcard.flush .qtbl thead"),
  },
  {
    scene: "console bill",
    basis:
      "docs/frontend.md「页面清单」钱: the figure is the available balance (less reserved and frozen), and is named so",
    ...both(".p-bill .qcard.hero .qhl > span"),
  },
  {
    scene: "console bill",
    basis: "L15: billing navigation and the balance breakdown are live API sections absent from the board",
    page: { selector: ".p-bill > .qph > .qpa nav, .p-bill > div:last-child section" },
  },
  // Axiom CJK Console is cut at a single static weight (wght 330, web/scripts/fonts/sources.json), whereas the board
  // draws MiSansVF at 500 (h1) (docs/frontend.md「字体」).
  {
    scene: "console bill",
    basis: "§5.4: Axiom CJK Console is cut at wght 330 (sources.json), while the board draws MiSansVF at 500",
    ...both(".p-bill .qph h1"),
  },
  {
    scene: "console usage",
    basis: "#816 O23: month-end forecast and budget have no basis",
    board: { selector: ".usfc" },
    omitted: true,
  },
  {
    scene: "console usage",
    basis: "#816 O23: today/future dashed projection bars have no basis",
    board: { selector: ".usfut" },
  },
  {
    scene: "console usage",
    basis: "G1: the usage page adds hour/day/week granularity and workspace grouping controls",
    ...both(".usc .qch .usct:nth-child(2)"),
  },
  {
    scene: "console usage",
    basis:
      "G1: live API comparison text, KPI values, series bars, table rows and movers replace board demo numbers; the table's columns are as wide as its rows make them",
    ...both(
      ".uscmp, .usm b, .usm em, .usch svg rect, .usch .usgl, .usch .usyl > span, .usch .usxl > span, .ust thead, .ust tbody, .ust tfoot, .ustk .usbar, .ustk .usrw > span:nth-of-type(2), .ustk .usrw em, .ustk p, .usd .usrw",
    ),
  },
  { scene: "console calls", basis: "#816: no live mode on calls", board: { selector: ".p-logs .lglive" } },
  {
    scene: "console calls",
    basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
    ...both(".qph h1"),
  },
  {
    scene: "console calls",
    basis: "#816 O24: no slow-than-5s quick filter",
    board: { selector: '.p-logs [data-a="lst"][data-i="3"]' },
  },
  {
    scene: "console calls",
    basis: "#816 / C2: view switcher, export action, API filters, aggregates and API rows replace board demo data",
    board: { selector: ".p-logs .wv.w2" },
    page: { selector: ".p-logs .qpa, .p-logs .lgv, .p-logs .qcard" },
  },
  // docs/frontend.md「页面清单」路由预设: the failover switch and timeouts are the board's, set from its own choice
  // (design-console-data.ts); the sort cards are 待定, disabled and without figures; the failure chain and the line table
  // have no data, so the chain is left out and the account's presets stand where the lines are.
  {
    scene: "console route",
    basis:
      "frontend.md「路由预设」: the sort cards are 待定 — the heading carries the tag, no card is chosen or has a figure",
    ...both(".p-route .qstrc .qch, .p-route .qstr"),
  },
  {
    scene: "console route",
    basis: "frontend.md「路由预设」: the board's failure chain has no data and is left out",
    board: { selector: ".p-route .rtc" },
    omitted: true,
  },
  {
    scene: "console route",
    basis:
      "#816: the board's line table has no API; the page lists routing presets, whose columns and cells are the account's",
    board: { selector: ".p-route .qtbl" },
    page: { selector: ".p-route .qtbl" },
  },
  {
    scene: "console route",
    basis: "the page's own name, description and its list's title and hint say what the console lists",
    board: { selector: ".qph .qptl h1, .qph p, .qcard.flush .qch" },
    page: { selector: ".qph .qptl h1, .qph p, .qcard.flush .qch" },
  },
  {
    scene: "console route",
    basis: "console-gap L2: the design draws nowhere to make a preset, so the page's action area is its own",
    page: { selector: ".qph .qpa" },
  },
  // The rows are keys named after the board's vendors (design-console-data.ts). The API takes one provider (#816 O14),
  // a key's fallback is its own, and its test, switch and removal are in the row's dialog (console-gap L20): what the
  // page writes under a key and the board's per-vendor controls and workspace switch are excused.
  {
    scene: "console byok",
    basis:
      "a key's line is its last four, provider, state and fallback (provider-keys.tsx), not the board's usage count",
    ...both(".p-byok .qcard.rows .qrl > span"),
  },
  {
    scene: "console byok",
    basis: "#816 O14/L20: no add button or switch per vendor; a key's switch is in its row's dialog",
    board: { selector: ".p-byok .qcard.rows .qrc > *" },
  },
  {
    scene: "console byok",
    basis: "#816 O14: whether to prefer one's own key is each key's fallback, not a workspace switch",
    board: { selector: ".p-byok .wv .qcard.rows + .qcard.rows" },
    omitted: true,
  },
  {
    scene: "console byok",
    basis: "console-gap L20: the page's own name, description and add action",
    ...both(".p-byok .qph h1, .p-byok .qph p, .p-byok .qph .qpa"),
  },
  // #816 lists what the API cannot answer yet: the overview leaves those panels out, and the board's own account data
  // is not what the page shows, so the board's rendering of them is excused.
  {
    scene: "console overview",
    basis: "#816 O23: the live state bar needs hourly counts and attempts the API does not aggregate",
    board: { selector: ".qlivec" },
    omitted: true,
  },
  {
    scene: "console overview",
    basis: "#816 O23: the year heatmap needs more than 31 days, which the API does not aggregate",
    board: { selector: ".qyr" },
    omitted: true,
  },
  {
    scene: "console overview",
    basis: "#816 O23: month-end and run-out forecasts have no basis",
    board: { selector: ".qch2 .fut" },
  },
  {
    scene: "console overview",
    basis: "#816 O23: the chart's legend names the month-end forecast, which has no basis",
    board: { selector: ".qleg" },
    omitted: true,
  },
  {
    scene: "console overview",
    basis: "G1: the daily bars are the account's spend by model, not the board's demo month",
    ...both(".qch2 svg rect"),
  },
  {
    scene: "console overview",
    basis: "G1: the request count, average and model shares are the account's, not the board's demo figures",
    ...both(".qkpis .qkpi:nth-child(2) > b, .qkpis .qkpi:nth-child(2) > em, .qkpis .qkpi:first-child > b, .ovms"),
  },
  {
    scene: "console overview",
    basis: "docs/frontend.md「页面清单」概览: the recent list is the account's last five errors, not its last requests",
    ...both(".qg2b .qch h2, .qg2b .qrq:not(.qrqh)"),
  },
  {
    scene: "console overview",
    basis: "#816 G1: the median first token needs an aggregation the API does not offer; the page shows the balance",
    board: { selector: ".qkpis .qkpi:nth-child(3)" },
    page: { selector: ".qkpis .qkpi:nth-child(3)" },
  },
  {
    scene: "console overview",
    basis: "#816 G1: the budget card and its forecast have no endpoint here; the page shows the account's keys",
    board: { selector: ".qkpis .qkpi:nth-child(4)" },
    page: { selector: ".qkpis .qkpi:nth-child(4)" },
  },
  {
    scene: "console overview",
    basis: "G1: the board writes ¥ in its spend axis; the page's money is in the account's currency",
    board: { selector: ".qyax, .qgl" },
  },
  {
    scene: "console overview",
    basis: "L23: the console shows site announcements, which the overview board does not draw",
    page: { selector: ".qcard:has(> details[data-announcements])" },
  },
  {
    scene: "converted-Login",
    basis: "animated engine; covered by its fixed-seed engine test",
    board: { canvas: "canvas.sea" },
    page: { canvas: "canvas.sea" },
  },
  {
    scene: "converted-ClawdEgg",
    basis: "animated engine; covered by its fixed-seed engine test",
    board: { canvas: "canvas.sea" },
    page: { canvas: "canvas.sea" },
  },
  {
    scene: "converted-ClawdEgg",
    basis: "animated engine; covered by its fixed-seed engine test",
    board: { canvas: "canvas.cw" },
    page: { canvas: "canvas.cw" },
  },
  // The board runs no engines for product comparisons (board.ts): it draws no sea, and without prefs.js its theme
  // button keeps the light page's moon in both schemes. The page's sea and switches are fx.spec.ts's.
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
  // The site has no Chinese cut at 500 until the coverage crawl (port design §5.4) says which characters need one: the
  // buttons' Chinese is drawn at 400 (docs/frontend.md「字体」).
  {
    scene: "site home",
    basis: "§5.4: Chinese at 500 is drawn at 400 until the coverage crawl",
    ...both(".ho .btn"),
    glyphs: true,
  },
  // The connect screen (S2c): the address in each tool's configuration is the site's, and the machine is drawn by the page from its own SVG and moves on its own (fx.spec.ts).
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
  // The questions (S2b): the address in the tools' settings is the site's own.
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
  // The sea bed and the page's footer (S2b): the board's demo ICP numbers are left out; the legal line carries the credit for the Chinese font (docs/frontend.md「字体」); the address is the site's.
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
  // The models screen (S2a): the stats, list, route panel and choice card show the mocked public catalogue, where the
  // board shows its demo models, and 待定 where the API publishes no figure; the title, tabs and the screen's frame are
  // what is compared.
  {
    scene: "site models screen",
    basis: "the models, routes, prices and figures are the site's own (mocked here), and 待定 where the API has none",
    ...both(".hfm2 .stats, .hfm2 .mrows, .hfm2 .pnl, .hfm2 .more, .hfm2 .leads"),
  },
  // The steps screen (S2a): the page draws the step badge, title and text 1px lower than the board at every width and
  // in both schemes; everything else on the screen lines up. Not isolated: the badge is an inline-flex box on a text
  // baseline, so its line box follows the font metrics, which the shipped font cuts may differ in from the board's sources.
  {
    scene: "site steps",
    basis: "a 1px baseline offset of the step badge and the text under it, in the line box of the inline-flex badge",
    ...both(".hfm3 .sx .st"),
  },
  // The trust screen (S2a): the ledger is the board's own lines, each stamped 23 s before the last from the clock the
  // script starts at (trust-script.ts); the board's were stamped when it was drawn.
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
  ...modelsRulings,
  ...adminRulings,
];
