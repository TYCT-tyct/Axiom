import type { Region } from "../regions.ts";

// The plugins page (#816, owner decision 3): the four plugin cards and the request snippet as drawn. The switches are
// drawn disabled and the function itself is 「待定」; a count would need a per-plugin figure the console API does not
// give, so none is drawn. The board draws each workspace level's copy and the personal level's shows.
const english: Record<string, string> = {
  m63ec276c63: "Coming soon",
  m83bb86c489: "The plugin switches are not connected yet; for now they only show.",
  ma7c07ca749:
    "The gateway accepts web, file-parser, response-healing and context-compression today; any other id returns 400. web is for chat requests only.",
  me806fbbe8e: "Plugins",
  ma781ea3f9d: "This workspace’s ",
  mb89f895e3b: "Which plugins requests carry by default.",
  me369180d1c: "Web search",
  ma78e27548a: "Searches the web before the model answers and cites the sources",
  mca49827adf: "Fetch a page",
  m454d01b906: "Give an address and the model reads the page text",
  m941635bfed: "Code execution",
  m28a1e3f782: "Runs Python in an isolated environment and returns the output and charts",
  m481acc2c14: "Image generation",
  mf18a931009: "The model can call an image model to draw",
  mbade69e420: "Turn one on or off inside a request",
  m21afc9dc34: "What a request writes overrides the default here",
};

function pluginsRegion(board: string): Region {
  return {
    board,
    name: "Plugins",
    roots: [".p-plugins"],
    page: "plugins",
    omit: [".wv.w0", ".wv.w1", ".ppuse", ".rlro"],
    // The board's snippet names ids the gateway refuses (code, fetch, image), so the page writes its own.
    slots: { badge: ".p-plugins .qph .qpa", code: ".p-plugins .qcode2" },
    elements: { ".p-plugins .qsw": { set: { disabled: "", "aria-disabled": "true" } } },
    english,
  };
}

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].map(pluginsRegion);
