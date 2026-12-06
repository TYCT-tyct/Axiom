import type { Ruling } from "./rulings.ts";

// The admin's frame (web/e2e/design-admin.ts), at every width: what in it is the API's data or this computer's, not the
// board's demo. A page's scene compares the page, so it excuses the same frame the same way.
const counts: Omit<Ruling, "scene"> = {
  basis:
    "the waiting counts are the mocked queues' (docs/frontend.md:40), and a phone's bar under its entries is the device's safe area (env(safe-area-inset-bottom)), where the board draws an iPhone's 30px",
  board: { selector: ".adnb, .adtb, .otabs" },
  page: { selector: "[data-admin] nav [role=img], [data-admin] nav[data-shell=tabs]" },
};
const account: Omit<Ruling, "scene"> = {
  basis:
    "the account is the session's, and the palette's keys are named as this computer names them, Ctrl K off a Mac (admin-shell.tsx searchKeys)",
  board: { selector: ".qgav, .gsr kbd" },
  page: { selector: "[data-admin] header button[aria-label='我的账号'], [data-admin] header kbd" },
};
const adminFrame = (scene: string): Ruling[] => [counts, account].map((ruling) => ({ scene, ...ruling }));

// The settings pages swap the sidebar for the settings' own, which has no counts, and the breadcrumb is 管理后台 and the
// page (docs/frontend.md:41), where the board adds 系统设置 between them.
const settingsFrame = (scene: string): Ruling[] => [
  { scene, ...account },
  {
    scene,
    basis: "docs/frontend.md:41: the breadcrumb is 管理后台 / the page; the board adds 系统设置 between them",
    board: { selector: ".adbc" },
    page: { selector: "[data-admin] header nav[aria-label], [data-admin] header [class*='_title_']" },
  },
  {
    scene,
    basis:
      "docs/frontend.md:49: 主题 is not built, so the settings sidebar has no such entry and what follows closes up",
    // On a phone the board has no settings sidebar, so the selector falls back to the board's own style sheet, which draws nothing.
    board: { selector: "nav[aria-label='设置导航'] .qnvg:nth-child(2) a:nth-of-type(2), style" },
    omitted: true,
  },
  {
    scene,
    basis:
      "the settings sidebar is the shell's drawing (the foundation unit's): its rows sit 1 to 4px off the board's, and its glyphs are the pinned AxApp's, as AxAdmin is not pinned (docs/frontend.md 决策与理由 后台各页按 AxAdmin 画板组合)",
    board: { selector: "nav[aria-label='设置导航'], .adtb" },
    page: { selector: "[data-admin] nav[aria-label='设置导航'], [data-admin] nav[data-shell=tabs]" },
  },
];

const cards = (scene: string, basis: string): Ruling => ({
  scene,
  basis,
  board: { selector: ".adscr .qcard" },
  page: { selector: "#main section" },
});
const rail = (scene: string, basis: string): Ruling => ({
  scene,
  basis,
  page: { selector: "#main aside" },
});

// A level's segmented control is edged on its thumb in --ctl-line, where the board's thumb is a raised white pill.
const levelThumb = (scene: string): Ruling => ({
  scene,
  basis:
    "docs/frontend.md:198,208: a component's boundary is at least 3:1 against what it sits on, so the selected thumb is outlined",
  board: { selector: ".qseg > i" },
  page: { selector: "[role=radiogroup] > i" },
});

// Form controls are edged in the control's own 1px line, where the boards draw a lighter 0.5px one (docs/frontend.md
// 「对比度令牌」, --ctl-line).
const controlEdges = (scene: string, board: string, page: string): Ruling => ({
  scene,
  basis: "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line",
  board: { selector: board },
  page: { selector: page },
});

// The sign-in card's words that are the product's, not the board's: the build's version under the card, a lockout the
// page cannot know before a session (docs/frontend.md:40), the authenticator's issuer and the console's own sentence for
// signing in as someone else (packages/ui/src/locales/zh.ts auth.mfa).
const authCard = (scene: string): Ruling[] => [
  controlEdges(scene, ".adinp", "#main label:has(> input), #main input"),
  {
    scene,
    basis: "docs/frontend.md:277: a signed-out page has the theme and language switches in its top corner",
    page: { selector: "body header" },
  },
  {
    scene,
    basis: "the version is the build's stamp (__AXIOM_VERSION__), not the board's 1.8.2",
    board: { selector: ".adauf" },
    page: { selector: "#main > p" },
  },
];

// The routing and plugins tabs sit in the normal sidebar; the settings pages in the settings' own (design-admin.ts).
const tabScenes = ["admin routing-defaults", "admin plugins-web", "admin plugins-file"];
const settingsPages = [
  "admin legal-documents",
  "admin settings-sign-in",
  "admin settings-registration",
  "admin settings-limits",
  "admin rate-limits",
  "admin settings-payments",
  "admin settings-mail",
  "admin alert-configuration",
  "admin settings-agent",
];
const inputScenes = [
  "admin routing-defaults",
  "admin plugins-file",
  "admin settings-sign-in",
  "admin settings-registration",
  "admin settings-limits",
  "admin settings-payments",
  "admin settings-mail",
];

export const adminRulings: Ruling[] = [
  ...["admin pricing-policy", "admin alert-events", ...tabScenes].flatMap(adminFrame),
  ...settingsPages.flatMap(settingsFrame),
  {
    scene: "admin routing-defaults",
    basis:
      "docs/domains/routing.md:32,82: the pause switch refuses calls on keys bound to a preset (503) where the board says they fall back, and the limits record has a live and a total number per layer plus the global budget, where the board draws five",
    board: { selector: ".adscr .qcard:nth-of-type(n+2)" },
    page: { selector: "#main section:nth-of-type(n+2)" },
  },
  {
    scene: "admin settings-sign-in",
    basis:
      "the third-party providers are the API's (github, google, linuxdo; api/admin.yaml SiteOAuthProvider), the board's are a demo set",
    board: { selector: ".adscr .qcard:nth-of-type(2)" },
    page: { selector: "#main section:nth-of-type(2)" },
  },
  {
    scene: "admin plugins-web",
    basis:
      "the engines are the mocked API's, and an engine's markup is a ratio (0.2 is 加价 20%, api/admin.yaml SearchEngine) where the board writes 向用户收 N 倍",
    board: { selector: ".adscr .qcard" },
    page: { selector: "#main section" },
  },
  cards(
    "admin settings-registration",
    "the rows' words are the settings registry's, each written for what the backend does (docs/frontend.md:49), and their values are the mocked API's, where the board's are a demo set's",
  ),
  cards(
    "admin settings-payments",
    "the rows' words are the settings registry's, each written for what the backend does (docs/frontend.md:49), and their values are the mocked API's, where the board's are a demo set's",
  ),
  cards(
    "admin settings-mail",
    "the rows' words are the settings registry's, each written for what the backend does (docs/frontend.md:49), and their values are the mocked API's, where the board's are a demo set's",
  ),
  cards(
    "admin settings-limits",
    "the rows' words are the settings registry's, each written for what the backend does (docs/frontend.md:49), and their values are the mocked API's, where the board's are a demo set's",
  ),
  cards(
    "admin plugins-file",
    "the rows' words are the settings registry's, each written for what the backend does (docs/frontend.md:49), and their values are the mocked API's, where the board's are a demo set's",
  ),
  {
    scene: "admin routing-defaults",
    basis: "the presets named in the default rows are the mocked API's, where the board's are a demo set",
    board: { selector: ".adscr .qcard:nth-of-type(1)" },
    page: { selector: "#main section:nth-of-type(1)" },
  },
  cards(
    "admin settings-agent",
    "the operations agent's cards are the API's own (docs/frontend.md:49): no running state (stop revokes every credential and cannot be taken back), credentials with their permissions and scope, caps with an autonomous and a hard level, and the price envelope per site; the board draws a start/stop status and one cap level",
  ),
  rail(
    "admin settings-agent",
    "the side column lists the page's own cards and the mocked audit log's recent changes (docs/frontend.md:49)",
  ),
  cards(
    "admin alert-configuration",
    "the rules are the API's (kind, threshold, duration, channel, no enabled flag), the channels carry their kind and no last-sent time, and the supplier balance lines are a card the board lacks (api/admin.yaml AlertRule, AlertChannel, LowBalanceThreshold)",
  ),
  cards(
    "admin rate-limits",
    "the API reads and writes one object's limit by tier, account or key and has no site-wide limit or list (api/admin.yaml:2258), so the page is a lookup with its row, where the board lists the set limits under a site-wide card",
  ),
  cards(
    "admin legal-documents",
    "LegalDocument has no publisher and the history of every version is kept below the current ones (api/admin.yaml:10553); published_at is shown in the shared time format",
  ),
  {
    scene: "admin settings-registration",
    basis: "docs/frontend.md:49: the registration codes are a card of their own, which the board lacks",
    page: { selector: "#main section:nth-of-type(4)" },
  },
  ...["admin settings-registration", "admin settings-limits", "admin alert-configuration", "admin settings-agent"].map(
    levelThumb,
  ),
  ...inputScenes.map((scene) => controlEdges(scene, ".adrow .adinp, .adrow .adpick", "#main input, #main select")),
  controlEdges("admin pricing-policy", ".adrow .adinp", "#main input"),
  controlEdges("admin alert-events", ".adsrch, .adseg", "#main search label, #main [role=radiogroup]"),
  {
    scene: "admin alert-events",
    basis:
      "the alerts are the mocked API's; AlertEvent (api/admin.yaml:9119) carries no reading or rule, so 当时的值 and 规则 are not columns",
    board: { selector: ".adtc, .adcnt, .adtabs em" },
    page: { selector: "#main table, #main search [role=status], #main [role=tablist] em" },
  },
  ...authCard("admin sign-in"),
  {
    scene: "admin sign-in",
    basis:
      "docs/frontend.md:40: the card does not say after how many tries an email is locked, a site setting unknown before a session",
    board: { selector: ".adan" },
    page: { selector: "#main form + p" },
  },
  ...authCard("admin mfa"),
  {
    scene: "admin mfa",
    basis: "the authenticator lists Axiom (the TOTP issuer); 账户 is the console's word for signing in as someone else",
    board: { selector: ".adauc > p, .adal" },
    page: { selector: "#main > div > p, #main button[type=button]" },
  },
];
