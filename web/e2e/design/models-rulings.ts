import type { Ruling } from "./rulings.ts";

export const both = (selector: string) => ({ board: { selector }, page: { selector } });
export const inScene = (scene: string, region: Omit<Ruling, "scene">): Ruling => ({ scene, ...region });

// The models pages (ModelPageDesk, ModelPageTablet, ModelPagePhone): the bar is the website's own and the pages show the
// site's catalogue where the boards show their demo models. What is compared is the layout around the data: the bar, the
// frame, the headings, the controls, the rail and the buttons. Each region below is data or a product fact, not layout.
const modelsBar = (scene: string): Ruling[] => [
  {
    scene,
    basis: "the brand mark is the site's own (docs/frontend.md「官网也跟随站点」), not the board's demo logo",
    board: { selector: ".tbbrand .tblogo" },
    page: { selector: "header > a svg" },
  },
  {
    scene,
    basis: "the key hint follows the visitor's platform (Ctrl K here), the board always draws ⌘K",
    ...both(".tbsr kbd, header kbd"),
    widths: [1440],
  },
];
const modelsList = (scene: string): Ruling[] => [
  ...modelsBar(scene),
  {
    scene,
    basis:
      "the count line, the type tabs (a count each, and 重排, a type of the catalogue) and the rows are the site's catalogue, mocked here, not the board's demo models (docs/domains/model-pages.md)",
    board: { selector: ".mdsub, .mdtabs, .mdc2l" },
    page: {
      selector:
        "section > div:first-child > div > p, section > div:nth-child(2) > div:first-child, section > div:nth-child(4)",
    },
  },
  {
    scene,
    basis:
      "docs/frontend.md「对比度令牌」: the controls' 1px edges are --ctl-line (3:1), where the board draws its lighter hairline",
    board: { selector: ".mdsrch, .mdview, .mdsort" },
    page: { selector: "section > div:first-child > label, section > div:nth-child(2) > .qseg" },
  },
  {
    scene,
    basis: "the filter groups' counts and bounds follow the catalogue",
    board: { selector: ".mdfgb" },
    page: { selector: "aside [class*='_fold_']" },
    widths: [1440],
  },
  {
    scene,
    basis:
      "the ask link at the list's end is the site's feedback form (docs/frontend.md「首页」 reserved entries), which the board does not draw",
    page: { selector: "section > p:last-child" },
  },
  {
    scene,
    basis:
      "the foot carries the MiSans credit the site must show (docs/frontend.md「字体」), the board's is its copyright alone",
    board: { selector: ".mdfoot" },
    page: { selector: "main > div > footer" },
  },
];
export const modelsRulings: Ruling[] = [
  ...modelsList("site models"),
  ...modelsList("site models signed-in"),
  {
    scene: "site models signed-in",
    basis: "the avatar's initial and the account's name are the signed-in account's, not the board's demo user",
    board: { selector: ".tbav" },
    page: { selector: 'header button[aria-label="我的账号"]' },
  },
  ...modelsBar("site model"),
  {
    scene: "site model",
    basis: "the model's name, id, maker and facts, and the sections' contents, are the catalogue's data, mocked here",
    board: { selector: ".mddt, .mddd, .mdfacts, .mds, .mdstk" },
    page: { selector: "main header > div:nth-child(2), main dl, main section[id^='s-']" },
  },
  {
    scene: "site model",
    basis:
      "the contents rail is laid out under the header, whose height follows the model's data (a description, the facts)",
    board: { selector: ".mdsec" },
    page: { selector: "main nav" },
  },
  {
    scene: "site model",
    basis:
      "the foot carries the MiSans credit the site must show (docs/frontend.md「字体」), the board's is its copyright alone",
    board: { selector: ".mdfoot" },
    page: { selector: "main > div > footer" },
  },
];
