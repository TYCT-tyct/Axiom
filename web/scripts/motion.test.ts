import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { motion } from "../packages/ui/src/motion.ts";

const read = (path: string) => readFileSync(join(import.meta.dirname, "../packages/ui/src", path), "utf8");
const kebab = (name: string) => name.replaceAll(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const tokens = Object.fromEntries(
  [...read("css/tokens.css").matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]),
);

it("keeps the scripts' scale equal to the stylesheets' tokens", () => {
  const css = (name: string) => tokens[`--d-${name}`];
  for (const [name, ms] of Object.entries(motion.ms)) expect(css(name)).toBe(`${ms}ms`);
  const curve = (text: string | undefined) => text?.replaceAll(/\s+/g, "");
  for (const [name, value] of Object.entries(motion.ease))
    expect(curve(tokens[`--ease-${kebab(name)}`])).toBe(curve(value));
});

// The button's own rules, read from its stylesheet: the press and the release are the two ends of one transition.
const button = read("components/action-button.module.css");
const rule = (selector: string) =>
  [...button.matchAll(new RegExp(`${selector.replaceAll(/[.:()]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "g"))]
    .map((m) => m[1])
    .join("\n");

it("presses to .975 in 60ms and lets go in 450ms on the spring, the colours at 120ms", () => {
  const pressed = rule(".root:active:not(:disabled)");
  expect(pressed).toContain("transform: scale(0.975)");
  expect(pressed).toContain("transition-duration: var(--d-press)");
  expect(tokens["--d-press"]).toBe("60ms");

  const resting = rule(".root");
  const lasts = /transition-duration:\s*([^;]+);/.exec(resting)?.[1]?.split(/,\s*/);
  const curves = /transition-timing-function:\s*([^;]+);/.exec(resting)?.[1]?.split(/,\s*(?=var)/);
  const properties = /transition-property:\s*([^;]+);/.exec(resting)?.[1]?.split(/,\s*/);
  const at = properties?.indexOf("transform") ?? -1;
  expect(at).toBeGreaterThanOrEqual(0);
  expect(lasts?.[at]).toBe("var(--d-release)");
  expect(curves?.[at]?.trim()).toBe("var(--ease-spring)");
  expect(lasts?.filter((_, i) => i !== at)).toEqual(Array(4).fill("var(--d-hover)"));
  expect(tokens["--d-release"]).toBe("450ms");
});

it("makes the release overshoot, and nothing else springs", () => {
  const [, y1, , y2] = (tokens["--ease-spring"]?.match(/[\d.]+/g) ?? []).map(Number);
  const at = (t: number, a: number, b: number) =>
    3 * (1 - t) ** 2 * t * (a ?? 0) + 3 * (1 - t) * t * t * (b ?? 0) + t ** 3;
  const peak = Math.max(...Array.from({ length: 1001 }, (_, i) => at(i / 1000, y1 ?? 0, y2 ?? 0)));
  expect(peak).toBeGreaterThan(1.01);
  for (const name of ["in-water", "out-water", "tide"] as const) {
    const [, a, , b] = (tokens[`--ease-${name}`]?.match(/[\d.]+/g) ?? []).map(Number);
    const top = Math.max(...Array.from({ length: 1001 }, (_, i) => at(i / 1000, a ?? 0, b ?? 0)));
    expect(top, name).toBeLessThanOrEqual(1.0001);
  }
});
