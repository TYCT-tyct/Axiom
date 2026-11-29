import type { Region } from "../regions.ts";

// AxApp has no models screen. Take the page column and the card around the key list, with slots for C7's content.
const frame = ".pin.wide.qpages";
const card = ".p-keys .wv.w2 > .qcard";

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].flatMap((board): Region[] => [
  {
    board,
    name: "ModelsFrame",
    roots: [frame],
    children: frame,
    // The shell's own .pin column holds this one, and the board's margin:0 auto makes a flex item as wide as its widest
    // content, so a wide table widened the page instead of scrolling in its box.
    css: { ".ov .pin.wide.qpages": "width:100%" },
  },
  {
    board,
    name: "ModelsCard",
    roots: [card],
    children: card,
    elements: { [card]: { set: { class: "qcard" } } },
  },
]);
