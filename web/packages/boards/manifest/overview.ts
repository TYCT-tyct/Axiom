import type { Region } from "../regions.ts";

// The labels the Overview slice's demo account came with, in English: its manifest file is the only place a translation is
// written, and the generated .en.ts takes them from here (README「画板机械转换」).
const overviewEnglish = {
  mba00f96381: "Retried on another route",
  m053461ce86: "Success",
  mfea405f9b0: "Overview",
  m4e509cd35b: "Site announcements",
  m2cea1d1d31: " New",
  m569c43d6cc: "Copy Base URL",
  mc7b62164df: "New key",
  m02e9734a51: "Spent this month",
  m393e124155: "Requests",
  mfd198d22ce: "Median first token",
  mbd8dbd5724: "Budget",
  ma3cc9c5725: "Daily spend",
  m19e7c0223e: "By model",
  m5073e9f5ed: "See usage",
  m5de8778457: "Recent requests",
  m27975a68f2: "All logs",
  m8b6ff49851: "Time",
  mc98e118e0a: "Model",
  m6320b4a872: "Status",
  m7fe8603c08: "Cost",
  mfa10f1a884: "+23% vs the same days of September",
  m3680acf4d7: "¥0.062 per request on average",
  m7b1ed4bf77: "99.76% succeeded",
  m1ab89346ec: "¥186 of ¥300, ¥248 expected by month end",
  mf1bb486c34: "Past 24 hours",
  m9c7f398259: "7-day daily average",
  mf339ee9ef2: "Month-end forecast",
  m0ebdd690bc: "A year of usage",
  m311fd2d94c: "Spend",
  me5af0394e2: "Flat",
  mbc295ff569: "3D",
  m62f99c9a0c: "Less",
  m1940119f05: "More",
  meedce9bb59: "Had failures",
  m47912ebb84: "Nov",
  m57844391cf: "Dec",
  m181a3f74ad: "Jan",
  m9915215705: "Feb",
  mb7c0413dcf: "Mar",
  m8eeedb2d82: "Apr",
  mfefbf068d3: "May",
  m3a19c1ae12: "Jun",
  m017cf8701f: "Jul",
  mf7dcaad1c0: "Aug",
  md67175f905: "Sep",
  mdde4ab8af9: "Oct",
  m51a75f4634: "Mon",
  ma4c3313deb: "Wed",
  mc9b87f516a: "Fri",
  m296de0e31f: "Normal",
  m0c0fb9aced: "11 requests in the past hour, 1 rerouted.",
  mb1b14fce8d: "126 requests",
  m29f73d9235: "Yesterday 11",
  mb6a3f57a1f: "Today 0",
  m43584f37c1: "Now",
  mf6bc13e9f9: "19,698 requests in total",
  m1762b08236: "¥1,205.54 in total",
};

// The words only the phone board's year card has.
const phoneYearEnglish = {
  m248bc1ff69: "Last 17 weeks",
  mb139c05d6c: "Usage in the last 17 weeks",
  mdfff9f3e3c: "10,719 requests in total",
};

// The rows the page repeats from the board's own, by prop name.
const overviewRepeats = (year: boolean) => ({
  models: ".ovmr",
  requests: ".qrq:not(.qrqh)",
  yTicks: ".qyax > span",
  gridLines: ".qgl > line",
  bars: ".qch2 > svg > rect:not(.fut)",
  forecast: ".qch2 > svg > rect.fut",
  liveBars: ".qlvbars > i",
  ...(year
    ? {
        // The board creates tower faces at runtime. Append the page’s per-day polygons only while the grid rises.
        yearCells: { selector: ".yrsv > g[data-i]", appendChildren: true as const },
        yearMonths: ".yrsv > text.mo",
        yearWeekdays: ".yrsv > text.wd",
      }
    : {
        yearCells: ".yrsv.ph > rect",
        yearMonths: ".yrsv.ph > text",
      }),
});

// The words the page supplies, by prop name; the year's totals differ by board.
const overviewText = (year: boolean) => ({
  spendWhole: ".qkpi:nth-child(1) > b",
  spendFraction: ".qkpi:nth-child(1) > b > .ct",
  spendNote: ".qkpi:nth-child(1) > em",
  requestTotal: ".qkpi:nth-child(2) > b",
  requestAverage: ".qkpi:nth-child(2) > em",
  ttft: ".qkpi:nth-child(3) > b",
  ttftNote: ".qkpi:nth-child(3) > em",
  balance: ".qkpi:nth-child(4) > b",
  balanceNote: ".qkpi:nth-child(4) > em",
  chartDate: ".qbl span",
  liveState: ".qlvl b",
  liveNote: ".qlvl div > span",
  liveDay: ".qlvs span:nth-child(1) b",
  liveAverage: ".qlvs span:nth-child(2) b",
  liveAxis: ".qlvx span",
  ...(year ? { yearRequests: ".yrR", yearSpend: ".yrC" } : { yearRequests: ".yrTot" }),
});

const announcementCard = ".qcard:has(> [data-announcements])";

// The team workspaces' views, the key-limit strip and the budget stay out (#816, O23; the budget waits for the
// guardrails). The chart's currency axis goes because the board writes ¥ in its CSS; the page's money comes from the
// account's currency. The live bar, the month-end forecast and the year heatmap are the page's own data.
function overviewRegion(board: string): Region {
  // The phone board draws the last 17 weeks as a flat card of its own, without the toggles or the spend; the wide board's
  // card is the 52 weeks with both.
  const year = board === "AxApp";
  return {
    board,
    name: "Overview",
    roots: [".p-ov"],
    page: "ov",
    omit: [
      ".qch2 > .qtip",
      ".qhits",
      ".qkpi .qsp",
      ".qkpi:nth-child(1) .cy",
      ".qkpi:nth-child(3) .cy",
      ".qkpi:nth-child(4) .cy",
      ".wv.w0",
      ".wv.w1",
    ],
    repeats: overviewRepeats(year),
    text: overviewText(year),
    attributes: {
      chartDateLeft: { selector: ".qbl span", attribute: "style" },
      liveDot: { selector: ".qlvd", attribute: "class" },
      ...(year ? { yearViewBox: { selector: ".yrsv", attribute: "viewBox" } } : {}),
    },
    before: { announcements: announcementCard },
    ...(year ? { slots: { yearTip: ".yrtip" } } : {}),
    elements: {
      // docs/frontend.md:28 uses the account’s unread count. The live disclosure takes the demo card’s place.
      [announcementCard]: { unless: "liveAnnouncements" },
      ".qleg": { unless: "hideForecast" },
      ".qlvx span:nth-child(2)": { set: { style: "{{liveMidStyle}}" } },
      ...(year
        ? {
            ".yrR": { unless: "hideYearRequests" },
            ".yrC": { unless: "hideYearSpend" },
            ".yrtip": { set: { class: "qtip yrtip {{yearTipCls}}", style: "{{yearTipStyle}}" } },
          }
        : {}),
    },
    ...(year ? { classes: { yearTipCls: ["on"] } } : {}),
    // The board draws the status dot green or idle; a bad last hour needs its own.
    css: {
      // A narrow frame (the tablet's, with a scrollbar) squeezes the axis under the bars; a label stays on one line.
      ".ov .qlvx span": "white-space:nowrap",
      // The axis's labels carry the account's currency; the board wrote its ¥ in CSS.
      ".ov .qchc .qyax span::before": "content:none",
      ".ov .qlvd.bad": "background:color-mix(in srgb,var(--bad) 14%,transparent)",
      ".ov .qlvd.bad i": "background:var(--bad);animation:none",
      // React appends the top face last; give it the same hover outline as the board's flat square.
      ".ov .qyr .yrsv g:hover polygon:last-child": "stroke:var(--t1);stroke-width:1px;vector-effect:non-scaling-stroke",
    },
    english: year ? overviewEnglish : { ...overviewEnglish, ...phoneYearEnglish },
  };
}

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].map(overviewRegion);
