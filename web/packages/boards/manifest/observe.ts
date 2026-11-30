import type { Region } from "../regions.ts";

// The observability page (#816, owner decision 3): the six destination cards as drawn. Connecting is 「待定」, so a card
// never shows "connected" and its button opens a dialog that takes nothing in. The board's note about the guardrails'
// "record content" setting is left out: guardrails are not built.
const english: Record<string, string> = {
  mba1902c7c9: "Observability",
  md498b718b7: "Forward each request’s record to the tools you already use, with no code change.",
  mebe300b9a4: "See each call’s input, output and timing; good for tuning prompts",
  ma5574109f0: "Connect",
  m7eb9372aae: "Keep it beside your service’s monitoring and alerts",
  m63044fc6a8: "See each agent call step by step",
  m15461e61e6: "Sent to your own address after every request",
  m3d8f624277: "Writes the records to object storage every hour for your own archive",
  m0ef2c67de1: "Only failures and overage alerts, not every request",
};

function observeRegion(board: string): Region {
  return {
    board,
    name: "Observe",
    roots: [".p-observe"],
    page: "observe",
    omit: [".wv.w0", ".wv.w1", ".rlro", ".qnote2"],
    slots: { badge: ".p-observe .qph .qpa" },
    // One handler opens the dialog of the card whose button was pressed, named by the board's own data-ob.
    elements: { ".p-observe .qdst .btn": { set: { onclick: "{{open}}" } } },
    english,
  };
}

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].map(observeRegion);
