import { expect, it } from "vitest";
import { type Chunk, closure, deferred } from "./budget.ts";

// A website's module graph: the entry loads the sea at idle and the preferences on a click; both share a helper, the
// preferences reach a further part that brings a drawing and a font, and the sea imports a module the entry already has.
const manifest: Record<string, Chunk> = {
  "index.html": { file: "index.js", isEntry: true, imports: ["_ui.js"], dynamicImports: ["sea.ts", "prefs.ts"] },
  "_ui.js": { file: "ui.js" },
  "sea.ts": { file: "sea.js", isDynamicEntry: true, imports: ["_math.js", "_ui.js"] },
  "prefs.ts": { file: "prefs.js", isDynamicEntry: true, imports: ["_math.js"], dynamicImports: ["dive.ts"] },
  "_math.js": { file: "math.js" },
  "dive.ts": {
    file: "dive.js",
    isDynamicEntry: true,
    imports: ["index.html"],
    assets: ["assets/figure.svg", "assets/face.woff2"],
  },
};

it("counts what loads after the first screen once each, with the assets it brings, and no font", () => {
  const first = closure(manifest, "index.html");
  expect([...first].sort()).toEqual(["_ui.js", "index.html"]);
  const later = deferred(manifest, first);
  expect([...later.chunks].sort()).toEqual(["_math.js", "dive.ts", "prefs.ts", "sea.ts"]);
  expect([...later.assets]).toEqual(["assets/figure.svg"]);
});

it("counts nothing for an app that loads nothing later", () => {
  const only = { "index.html": { file: "index.js", isEntry: true } };
  expect(deferred(only, closure(only, "index.html"))).toEqual({ chunks: new Set(), assets: new Set() });
});

it("leaves out a page another address opens, and what only it reaches: its document is a first screen of its own", () => {
  const routed: Record<string, Chunk> = {
    ...manifest,
    "index.html": {
      file: "index.js",
      isEntry: true,
      imports: ["_ui.js"],
      dynamicImports: ["sea.ts", "prefs.ts", "models.tsx"],
    },
    "models.tsx": {
      file: "models.js",
      isDynamicEntry: true,
      imports: ["_models-only.js", "_math.js"],
      dynamicImports: ["chart.ts"],
    },
    "_models-only.js": { file: "models-only.js" },
    "chart.ts": { file: "chart.js", isDynamicEntry: true },
  };
  const later = deferred(routed, closure(routed, "index.html"), new Set(["models.tsx"]));
  expect([...later.chunks].sort()).toEqual(["_math.js", "dive.ts", "prefs.ts", "sea.ts"]);
});
