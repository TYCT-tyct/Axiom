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
    page: { selector: "[data-admin] header nav[aria-label]" },
  },
];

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
