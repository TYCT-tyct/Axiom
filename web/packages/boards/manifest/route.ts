import type { Region } from "../regions.ts";

// The Routing page (#747, #816 owner decision 6): the account's failover switch and timeout as drawn, the sort cards
// marked 「待定」, and the account's routing presets in the board's table of lines. The chain drawing under the failover
// card animates made-up lines, and the sort cards' figures are made up too, so both are left out; no endpoint names a
// line for a user, so the table lists presets, and its last column gives way to the row's own name — a button that
// opens the console's editor, which the design has none of (console-gap L2).
const routeEnglish = {
  m2ab93e3755: "When a request names no line, this workspace picks by these rules.",
  mf940739d4d: "Line A",
  mb770360c59: "Official, direct",
  m296de0e31f: "Fine",
  mf55252e7da: "0.82 s",
  mbe5bdd33a5: "Official price",
  ma9ef9e0623: "Line B",
  m376cbd8cfc: "Third party",
  m9d029bd063: "0.95 s",
  m4113faff49: "23% cheaper",
  m03667795a2: "Line C",
  m9c1e885e8f: "0.71 s",
  mbbf4f33047: "31% cheaper",
  mc390b4e5b1: "Line D",
  mefe09e7ac6: "Unsteady",
  m97f979871d: "1.42 s",
  m53b0eaf669: "35% cheaper",
  mb9670c85a4: "Routing",
  m54341b67f3: "Only an owner or an administrator can change these settings; you can see them.",
  m223b24b821: "Line",
  m2a60026a5f: "A line switched off is never picked, not even by name.",
  m6320b4a872: "Status",
  mfd198d22ce: "Median first token",
  mcd1c07b148: "Up 7 days",
  m0f4371a7a9: "Price",
  mf4f0ead111: "Enabled",
  m495d02a865: "What matters most when picking a line",
  mfdc85f234c: "Lowest price",
  mbcb32cd2eb: "For the same model, take the cheapest line first",
  m2766c413f0: "Fastest first token",
  mc21cc262fc: "Take the line with the fastest recent first token first",
  m1ead69f182: "Highest throughput",
  me86942e1a2: "Take the line that generates the most per second first; good for long outputs",
  m5b26b6d9bd: "When a request fails",
  mb4f0e73773: "Switch lines automatically on failure",
  mdf422da46f: "On a timeout or an error, try the next line; the failed part isn’t charged",
  mc0b22a1165: "Timeout for the first token",
  m03510755ab: "5 s",
  m6fc85930cc: "8 s",
  m7b53eb921d: "15 s",
};

function routeRegion(board: string): Region {
  return {
    board,
    name: "Route",
    roots: [".p-route"],
    page: "route",
    omit: [
      // The board draws each workspace's copy of the page and shows the one the shell's level selects; the console keeps
      // the account's own, the second variant (O1, #816).
      ".wv.w0",
      ".wv.w1",
      ".qstr em",
      ".rtc",
      // The switch per line. A preset's default for new keys is one choice per account rather than one per row, so it
      // lives on the account's default in the row's own dialog, and the column goes.
      ".qtbl thead th:nth-child(6)",
      ".qtbl tbody td:nth-child(6)",
    ],
    // The page's own paragraph and its action have the console's words and controls.
    // The sort cards' heading carries the page's 「待定」 badge beside it.
    slots: { description: ".p-route .qph p", create: ".p-route .qph .qpa", sortHeading: ".qstrc .qch" },
    repeats: { presets: ".qtbl tbody tr" },
    text: {
      title: ".qph h1",
      notice: ".rlro span",
      listTitle: ".qcard.flush .qch h2",
      listHint: ".qcard.flush .qch p",
      colName: ".qtbl thead th:nth-child(1)",
      colLayer: ".qtbl thead th:nth-child(2)",
      colRules: ".qtbl thead th:nth-child(3)",
      colKeys: ".qtbl thead th:nth-child(4)",
      colVersion: ".qtbl thead th:nth-child(5)",
    },
    elements: {
      // Choosing a sort is 「待定」: a preset's rules carry the sort a key routes by.
      ".qstrc .qstr": { set: { disabled: "", "aria-disabled": "true" } },
      // The switch and the timeout are the account's setting, which only someone who may change keys changes, and
      // which a write in flight holds.
      ".qcard.rows .qsw": { set: { disabled: "{{locked}}", "aria-pressed": "{{fallbacks}}" } },
      ".qcard.rows .qseg button": { set: { disabled: "{{locked}}" } },
      ".qcard.rows .qseg": { set: { "data-unset": "{{unset}}" } },
      // A row's name opens the preset: a button's role and keys keep the board's look, as the shell's menu entries do.
      ".qtbl tbody .qkn b": {
        set: {
          role: "button",
          tabindex: "0",
          "aria-label": "preset",
          onclick: "{{openPreset}}",
          onkeydown: "{{press}}",
        },
      },
      // The row's id, which the handler reads, and whether it is what a new key takes, which the design marks in words
      // the page supplies: the design scene finds the default's row whichever language the page is in.
      ".qtbl tbody tr": { set: { "data-id": "preset", "data-default": "false" } },
    },
    // A control the page disables (the sort cards, and the failover controls while locked) neither looks nor feels
    // pressable; the timeout's marker hides while the account leaves the platform's wait.
    css: {
      '.ov .p-route .qseg[data-unset="true"] > i': "opacity:0",
      ".ov .p-route .qstr:disabled": "cursor:default;opacity:.6;background:none",
      ".ov .p-route .qsw:disabled": "cursor:default;opacity:.6",
      ".ov .p-route .qseg button:disabled": "cursor:default",
    },
    english: routeEnglish,
  };
}

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].map(routeRegion);
