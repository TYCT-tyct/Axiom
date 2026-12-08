import { describe, expect, it } from "vitest";
import { normalizeEngineMotion, normalizeMotion } from "./boards/motion.ts";
import { motionFindings } from "./motion-check.ts";
import { check } from "./styles.ts";

const sheet = (body: string) => ({ "packages/ui/src/components/box.module.css": `.root {\n  ${body}\n}\n` });
const script = (path: string, text: string) => ({ [path]: text });

describe("the motion check", () => {
  it.each([
    { name: "a literal duration", body: "transition: opacity 250ms var(--ease-in-water);", want: "duration 250ms" },
    { name: "an ease-out keyword", body: "transition: opacity var(--d-base) ease-out;", want: "curve ease-out" },
    {
      name: "a literal curve",
      body: "animation: x var(--d-base) cubic-bezier(0.3, 1, 0.3, 1);",
      want: "curve cubic-bezier",
    },
    { name: "linear on a transition", body: "transition: opacity var(--d-base) linear;", want: "linear" },
    { name: "the old variables", body: "transition: opacity var(--dur) var(--ease);", want: "not a motion token" },
    { name: "a longhand duration", body: "transition-duration: 250ms;", want: "duration 250ms" },
    {
      name: "the spring outside the button",
      body: "transition: transform var(--d-base) var(--ease-spring);",
      want: "springs",
    },
  ])("fails on $name", ({ body, want }) => {
    expect(motionFindings(sheet(body)).join("\n")).toContain(want);
  });

  it.each([
    "transition: opacity var(--d-base) var(--ease-in-water), visibility 0s var(--d-hover);",
    "animation: x var(--d-slow) var(--ease-out-water) both;",
    "animation: spin 800ms linear infinite;",
    "transition: opacity var(--d-hover) var(--ease-in-water) 90ms;",
    "animation-duration: var(--life);",
    "transition-duration: 1ms !important;",
    "transition: var(--tx-colour);",
  ])("passes %s", (body) => {
    expect(motionFindings(sheet(body))).toEqual([]);
  });

  // The tokens file as the pages have it: the check reads what it defines.
  const tokens = {
    "packages/ui/src/css/tokens.css": ":root {\n  --ease-tide: x;\n  --d-base: 1ms;\n  --tx-colour: y;\n}\n",
  };

  it("fails on a var() to a motion token nothing defines, wherever it is, so the motion cannot silently stop", () => {
    const board = (body: string) => ({ ...tokens, "packages/boards/src/AxApp/board.css": `.a{${body}}` });
    expect(motionFindings(board("animation:x var(--d-base) var(--ease-tide)"))).toEqual([]);
    expect(motionFindings(board("animation:x var(--d-base) var(--ease-tidal)")).join("\n")).toContain(
      "var(--ease-tidal) is not defined in tokens.css",
    );
    expect(motionFindings(board("transition:var(--tx-missing)")).join("\n")).toContain("not defined");
  });

  it("fails on an entry that does not load the tokens", () => {
    const entries = [
      "packages/boards/demo/main.tsx",
      "site/src/main.css",
      "console/src/main.css",
      "admin/src/main.css",
    ];
    const message = "motion: an entry that can show board CSS must load tokens.css";
    for (const entry of entries) {
      expect(motionFindings({ ...tokens, [entry]: "import './other.css';" })).toEqual([`${entry}:1: ${message}`]);
      expect(motionFindings({ ...tokens, [entry]: '@import "@axiom/ui/tokens.css";' })).toEqual([]);
    }
  });

  it("reads generated stylesheets too, and is part of the style check with no baseline", () => {
    const generated = {
      "packages/boards/src/AxApp/regions.css": "/* @generated */\n.a{transition:color 250ms ease-out}",
    };
    expect(motionFindings(generated)).not.toEqual([]);
    const failures = check(sheet("transition: opacity 250ms var(--ease-in-water);"), {
      migrated: ["packages/ui/"],
      counts: {},
    });
    expect(failures.filter((f) => f.includes(": motion:"))).toHaveLength(1);
  });

  it("reads scripts, and leaves the hand-timed choreography alone", () => {
    const animate = "el.animate([], { duration: 250, easing: 'ease-out' });";
    expect(motionFindings(script("site/src/home/a.ts", animate))).toHaveLength(2);
    expect(motionFindings(script("packages/fx/src/crossing.ts", animate))).toEqual([]);
    expect(motionFindings(script("site/src/home/a.test.ts", animate))).toEqual([]);
    expect(
      motionFindings(
        script("site/src/home/a.ts", "el.animate([], { duration: motion.ms.base, easing: motion.ease.tide });"),
      ),
    ).toEqual([]);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the text is the script under test.
    const tokens = "el.style.transition = `opacity ${motion.ms.base}ms ${motion.ease.inWater}`;";
    expect(motionFindings(script("site/src/home/a.ts", tokens))).toEqual([]);
    expect(
      motionFindings(script("site/src/home/a.ts", 'el.style.transition = on ? "transform 250ms ease-out" : "none";')),
    ).toHaveLength(1);
    expect(
      motionFindings(script("site/src/home/a.ts", "el.animate([], { duration: 12_000, easing: 'linear' });")),
    ).toEqual([]);
  });
});

describe("the board stylesheets' conversion onto the scale", () => {
  const norm = (css: string) => normalizeMotion(css);
  it.each([
    {
      name: "a colour change is a hover",
      css: ".a:hover{transition:color 250ms ease-out}",
      want: ".a:hover{transition:color var(--d-hover) var(--ease-in-water)}",
    },
    {
      name: "an appearing thing arrives",
      css: ".a{transition:opacity 250ms ease-out}",
      want: ".a{transition:opacity var(--d-base) var(--ease-in-water)}",
    },
    {
      name: "a moving thing tides",
      css: ".a{transition:width var(--dur) var(--ease)}",
      want: ".a{transition:width var(--d-base) var(--ease-tide)}",
    },
    {
      name: "a press is 60ms",
      css: ".a:active{transition:transform 250ms ease-out}",
      want: ".a:active{transition:transform var(--d-press) var(--ease-in-water)}",
    },
    {
      name: "a delayed hide leaves, faster than it came",
      css: ".a{transition:opacity 250ms ease-out,visibility 0s linear 250ms}",
      want: ".a{transition:opacity var(--d-hover) var(--ease-out-water),visibility 0s var(--d-hover)}",
    },
    {
      name: "a dialog's out state leaves in 200",
      css: ".nkdlg.out{transition:opacity 250ms ease-out}",
      want: ".nkdlg.out{transition:opacity var(--d-base) var(--ease-out-water)}",
    },
    {
      name: "a dialog comes in over 320",
      css: ".a{animation:nkIn 250ms ease-out both}",
      want: ".a{animation:nkIn var(--d-slow) var(--ease-in-water) both}",
    },
    {
      name: "a status dot breathes in 3s",
      css: ".a{animation:qlv 1.6s var(--ease) infinite}",
      want: ".a{animation:qlv 3s var(--ease-tide) infinite}",
    },
    {
      name: "a long animation keeps its length",
      css: ".a{animation:nkRow 2s ease-out both}",
      want: ".a{animation:nkRow 2s var(--ease-in-water) both}",
    },
    {
      name: "a loop keeps linear",
      css: ".a{animation:rlRun 1400ms linear infinite}",
      want: ".a{animation:rlRun 1400ms linear infinite}",
    },
    { name: "keyframes are left alone", css: "@keyframes k{from{opacity:0}}", want: "@keyframes k{from{opacity:0}}" },
    {
      name: "button transitions keep their separate durations and settle without a spring",
      css: ".btn{transition-duration:120ms,450ms;transition-timing-function:cubic-bezier(.16,1,.3,1),cubic-bezier(.3,1.25,.55,1)}",
      want: ".btn{transition-duration:var(--d-hover),var(--d-base);transition-timing-function:var(--ease-in-water),var(--ease-tide)}",
    },
    {
      name: "the theme icon keeps its calculated duration",
      css: ".sun{transition:transform calc(var(--tbd,1400ms) * .58) cubic-bezier(0.5,0,0.3,1)}",
      want: ".sun{transition:transform calc(var(--tbd,1400ms) * .58) var(--ease-tide)}",
    },
    { name: "a lone duration", css: ".a{animation-duration:300ms}", want: ".a{animation-duration:var(--d-base)}" },
    {
      name: "off stays off",
      css: ".a{transition-duration:1ms!important}",
      want: ".a{transition-duration:1ms!important}",
    },
  ])("$name", ({ css, want }) => {
    expect(norm(css)).toBe(want);
  });

  it("is idempotent, so a stylesheet converted twice does not drift, and its output passes the check", () => {
    const css =
      "@media (min-width:1px){.a{transition:opacity 250ms ease-out,transform 250ms var(--easeB)}.b{animation:qpin 250ms var(--ease) both}}";
    const once = norm(css);
    expect(norm(once)).toBe(once);
    expect(motionFindings({ "packages/boards/src/X/board.css": once })).toEqual([]);
  });

  it("puts the engines' fades on the scale", () => {
    expect(normalizeEngineMotion("a.animate(k, { duration: 250, easing: 'ease-out', fill: 'forwards' })")).toContain(
      "duration: 200",
    );
  });
});
