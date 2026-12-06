import type { Ruling } from "./rulings.ts";

// The admin's settings pages (system settings, routing defaults, the plugins' settings, the pricing policy) against the
// AxAdmin boards (web/e2e/design-admin.ts). Their rows hold the board's own saved values (design-admin-data-settings.ts),
// so a ruling here names only what the product does otherwise on purpose, with its basis.

// Form controls are edged in the control's own 1px line, where the boards draw a lighter 0.5px one (docs/frontend.md
// 「对比度令牌」, --ctl-line): only the edges are excused, so the values inside the boxes are compared.
const fieldEdges = (scene: string): Ruling => ({
  scene,
  basis: "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line",
  board: { selector: ".adrow .adinp, .adrow .adpick, .adrow .adchips" },
  page: { selector: "#main label:has(> input), #main label:has(> select), #main div:has(> input[aria-label])" },
  edges: true,
});

const fieldScenes = [
  "admin pricing-policy",
  "admin routing-defaults",
  "admin plugins-file",
  "admin settings-sign-in",
  "admin settings-registration",
  "admin settings-limits",
  "admin settings-payments",
  "admin settings-mail",
];

export const adminSettingsRulings: Ruling[] = [...fieldScenes.map(fieldEdges)];
