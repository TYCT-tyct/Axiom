// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { clearCompare, compareLimit, readCompare, setCompare, toggleCompare } from "./compare-store";

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  clearCompare();
});

it("adds up to the limit, refuses one more, and takes a picked model out", () => {
  const outcomes = ["a", "b", "c", "d", "e"].map(toggleCompare);
  expect(outcomes).toEqual(["added", "added", "added", "added", "full"]);
  expect(readCompare()).toHaveLength(compareLimit);
  expect(toggleCompare("b")).toBe("removed");
  expect(readCompare()).toEqual(["a", "c", "d"]);
});

it("keeps the pick in storage for the next page, and tells every listener", () => {
  const heard = vi.fn();
  window.addEventListener("axiom:compare", heard);
  toggleCompare("x/y");
  expect(JSON.parse(localStorage.getItem("axiom.compare") ?? "")).toEqual(["x/y"]);
  expect(heard).toHaveBeenCalled();
  window.removeEventListener("axiom:compare", heard);
});

it.each([
  ["not JSON", "{"],
  ["not a list", '{"a":1}'],
  ["too many and repeated", '["a","a","b","c","d","e"]'],
])("reads a stored value that is %s safely", (_, text) => {
  localStorage.setItem("axiom.compare", text);
  expect(readCompare().length).toBeLessThanOrEqual(compareLimit);
  expect(new Set(readCompare()).size).toBe(readCompare().length);
});

it("keeps the pick for the page when storage refuses it", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  setCompare(["a", "b"]);
  expect(readCompare()).toEqual(["a", "b"]);
});
