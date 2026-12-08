import { type NavGroup, navGroups, navPath } from "../../ui/src/site-nav.ts";
import type { Region } from "../regions.ts";

// The website's frame and first screen (#747 S1), in the wide layout (Site) and the narrow one (SitePhone, whose markup
// and CSS the two tablet boards repeat byte for byte). The frame keeps the header, the theme toggle, the language
// panel and the island: they sit beside the scroller the screens go in, and a region has one slot. The first
// screen is the same in both layouts, so it is cut once.
// The English of the frame's and the first screen's words, by locale key. Where prefs.js also writes a text (its COPY
// and UI tables), this is its wording, so the page and the engine never disagree.
const siteEnglish: Record<string, string> = {
  m2687ccdbb1: "Docs",
  md006830a9e: "Read the docs",
  m9bae680405: "Main navigation",
  m217cfe7db1: "Following system",
  m4ce4cafdd0: "Menu",
  mc98e118e0a: "Models",
  m44ce7ae909: "Search",
  m1ee95aa947: "Rankings",
  m0164f80178: "All models",
  m223b24b821: "Routes",
  m10493d06b9: "Discover",
  mbc4b2dbbb7: "Compare",
  m7913c8fe6a: "Model rankings",
  m81f9dceef3: "Speed rankings",
  m7ea2dbe244: "Evaluations",
  m1e2df9c307: "Log in",
  mc4fb62202b: "Sign up",
  mb90a8ac9c4: "Choose a language",
  m3fd47edce4: "Close",
  m4144869c18: "Search languages",
  m9937e365aa: "简体中文",
  mcaf724c6bd: "Sign up and get an API key",
  m2e2a3b1e5d: "One key for every model",
  m0d0cee5072: "Every route is tested. You pay for the route that served you.",
  m854975fac5: "On this page",
  m6ebdfb798f: "Surface",
  mf3b3924597: "Connect",
  m446d270979: "Models and routes",
  mc7765bcffd: "Three steps",
  m97d3aaa40b: "Before production",
  m45a6d115fd: "FAQ",
  m8c0f8088c6: "Seabed",
};
// The docs and signing in again in the island (wide: after its two menu triggers) or in the menu sheet (narrow: after
// the two folding groups, each a name and its rows).
const menuLinks = (board: string) =>
  Object.fromEntries(
    (board === "Site"
      ? [
          ["menuDocsHref", ".isl .ixi > :nth-child(3)"],
          ["menuSignInHref", ".isl .ixi > :nth-child(4)"],
        ]
      : [
          ["menuDocsHref", ".sheet .shl > :nth-child(5)"],
          ["menuSignInHref", ".sheet .shl > :nth-child(6)"],
        ]
    ).map(([name, selector]) => [name, { selector, attribute: "href" }]),
  );
// The phone's sheet folds the models and the rankings open in place (topbar design 「手机菜单」); the count of the
// published models stands beside 全部模型.
const sheetGroup = (group: NavGroup, button: string, hole: string) => {
  const panel = `${button} + .hsxb`;
  return {
    [button]: { set: { class: `big hsx {{${hole}}}`, "data-fold": group, "aria-expanded": `{{${hole}Open}}` } },
    [panel]: { set: { class: `hsxb {{${hole}}}` } },
    ...Object.fromEntries(
      navGroups[group].map((page, i) => [`${panel} .hsr2:nth-child(${i + 1})`, { set: { href: navPath[page] } }]),
    ),
  };
};
// The site's own logo and name go in the brand's places (docs/frontend.md「主题与自由度」): the page fills them, with the
// board's mark (the Mark region) when the site has no logo or it fails to load.
const brand = [".bar .brand > *", ".sheet .brand > *", ".isl .im > *"];
const otherLanguages = ["zh-TW", "ja", "ko", "es", "de", "fr", "pt", "ru"].map((code) => `#lp-${code}`);
const siteRegions: Region[] = [
  ...["Site", "SitePhone"].map(
    (board): Region => ({
      board,
      name: "Shell",
      roots: [".tr.site"],
      // the sign-in page and the transition are the console's (S3); the site has two languages; the board's tour is
      // left out: the page does not move the reader on its own
      omit: [
        ".tr > .lg",
        ".tr > .fly",
        ".tr > canvas.ui",
        ".tr .tour",
        ...brand,
        ...otherLanguages,
        // docs/frontend.md:19 keeps the route count empty until the API supplies it.
        ...(board === "SitePhone" ? [".shl .hsr2:nth-child(2) > em"] : []),
      ],
      children: ".hs",
      text: {
        search: ".bar .nav.mid .hsr > span",
        models: ".bar .nav.mid [data-nav-group=models] > span",
        rank: ".bar .nav.mid [data-nav-group=rankings] > span",
        language: ".bar .lang [data-i18n]",
        signIn: ".bar .login > span",
        signUp: ".bar .btn.primary > span",
        ...(board === "SitePhone" ? { modelsCount: '.shl a[href="/models"] > em' } : {}),
      },
      attributes: {
        home: { selector: ".bar .brand", attribute: "href" },
        islandLabel: { selector: ".isl .im", attribute: "aria-label" },
        docsHref: { selector: ".bar .nav.mid > a", attribute: "href" },
        signInHref: { selector: ".bar .login", attribute: "href" },
        signUpHref: { selector: ".bar .btn.primary", attribute: "href" },
        ...menuLinks(board),
        menuSignUpHref: { selector: ".isl .btn", attribute: "href" },
        ...(board === "Site" ? {} : { sheetSignUpHref: { selector: ".sheet .shf a", attribute: "href" } }),
      },
      classes: {
        modeCls: ["dark", "light"],
        barCls: ["away"],
        islCls: ["on", "hide", "open"],
        sheetCls: ["on"],
        ...(board === "SitePhone" ? { foldModels: ["on"], foldRankings: ["on"] } : {}),
      },
      elements: {
        "[data-hn=models]": { set: { "data-nav-group": "models" } },
        "[data-hn=rank]": { set: { "data-nav-group": "rankings" } },
        ...(board === "SitePhone"
          ? {
              ...sheetGroup("models", ".shl > button:first-of-type", "foldModels"),
              ...sheetGroup("rankings", ".shl > button:nth-of-type(2)", "foldRankings"),
            }
          : {}),
      },
      english: siteEnglish,
    }),
  ),
  {
    board: "Site",
    name: "FirstScreen",
    roots: [".hs > main"],
    children: "h1 > [data-i18n]",
    // the strip's two names light when the whale or Clawd answers them (whale-egg.js, clawd-cast.js)
    // docs/frontend.md:162 keeps this link on sign-in even when the language engine refreshes the bar.
    elements: { ".cta .primary > span": { set: { "data-i18n": null } } },
    states: ["wh-lit", "cw-lit"],
    // Clawd's lit term uses the contrast-checked token (4.5:1 in light, board's #d97757 in dark)
    css: { ".ho .main .fam:not(.under *) > span.cw-lit": "color:var(--clawdT)" },
    text: {
      lede: ".lede > span",
      signIn: ".cta .primary > span",
    },
    attributes: {
      signInHref: { selector: ".cta .primary", attribute: "href" },
      docsHref: { selector: ".cta .outline", attribute: "href" },
    },
    english: siteEnglish,
  },
  { board: "Site", name: "Mark", roots: [".bar .brand > svg"] },
  {
    board: "Site",
    name: "Headline",
    roots: ["h1 > [data-i18n] > .ph"],
  },
];

/** @public loaded by regions.ts from the directory listing */
export default siteRegions;
