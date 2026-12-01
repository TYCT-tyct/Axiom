import { describe, expect, it } from "vitest";
import { consoleHref } from "./console-link";

describe("the admin's link to the user console", () => {
  it.each([
    ["an origin", "https://console.example.com", "https://console.example.com/console/"],
    ["an origin with a trailing slash", "https://console.example.com/", "https://console.example.com/console/"],
    ["no console domain", undefined, undefined],
    ["an empty origin", "", undefined],
  ])("opens the console path for %s", (_name, origin, want) => {
    expect(consoleHref(origin)).toBe(want);
  });
});
