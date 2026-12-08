import type { Region } from "../regions.ts";

const english = {
  m81e531c3b1: "Appearance and language",
  m30ba945264: "Only changes how things look to you.",
  m86a63f23a0: "Appearance",
  m9f6fee1aba: "Language",
  mb5d72c5c00: "Time zone",
  mad336f7791: "Times in the log and charts",
  mfdd70192d9: "Show icons in the top bar path",
  m58399a6a9b: "Table density",
  // The drawing's own choices, which the page replaces with its controls.
  m616df9ed2a: "SystemLightDark",
  m82b209f47c: "ChineseEnglish",
  m81fb7d7fa9: "China Standard Time (UTC+8)",
  m1b19ed56b6: "ComfortableCompact",
};

// The preferences page of the account level: its title, the lede and one card of rows, each row's control left to the
// page. The appearance and the density are the board's segmented controls and the path icons its switch; the language is
// the website's own list (the board draws two choices where the site offers many), and the time zone a select, since
// the board's picker lists five. None of them is more than this browser's own.
const slots = {
  look: ".qcard > .qrow:nth-child(1) > .qrc",
  language: ".qcard > .qrow:nth-child(2) > .qrc",
  zone: ".qcard > .qrow:nth-child(3) > .qrc",
  icons: ".qcard > .qrow:nth-child(4) > .qrc",
  density: ".qcard > .qrow:nth-child(5) > .qrc",
};

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].map(
  (board): Region => ({
    board,
    name: "Prefs",
    roots: [".p-prefs"],
    page: "prefs",
    render: {
      root: ".p-prefs",
      actions: [["go", "prefs"]],
      viewport: { width: board === "AxAppPhone" ? 390 : 1440, height: 900 },
    },
    slots,
    elements: { ".p-prefs": { set: { style: "{{pageStyle}}" } } },
    english,
  }),
);
