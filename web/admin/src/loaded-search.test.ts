import { expect, it } from "vitest";
import { emptyOf } from "./loaded-search";

// A search over the rows that are loaded cannot say "nothing matches" while there are rows it has not seen.
it.each([
  { case: "no search, nothing narrowed", searching: false, more: false, exact: false, want: "none" },
  { case: "no search, nothing narrowed, more pages", searching: false, more: true, exact: false, want: "none" },
  { case: "a search over every row", searching: true, more: false, exact: false, want: "noMatch" },
  { case: "a search with more rows to load", searching: true, more: true, exact: false, want: "loaded" },
  { case: "exact conditions the server applied", searching: false, more: true, exact: true, want: "noMatch" },
  { case: "a search over exact conditions, more rows", searching: true, more: true, exact: true, want: "loaded" },
] as const)("says $want for $case", ({ searching, more, exact, want }) => {
  expect(emptyOf({ searching, more, exact })).toBe(want);
});
