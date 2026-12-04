// What an empty list says when a search or a segment narrows the rows loaded so far (the audit log, the plugin requests:
// the API has no free-text search). Over every row, nothing matching is an answer; with pages still to load it is only
// "not in the rows loaded", and the page offers to load more instead of saying nothing matches.
export type Empty = "none" | "noMatch" | "loaded";

export function emptyOf({ searching, more, exact }: { searching: boolean; more: boolean; exact: boolean }): Empty {
  if (searching && more) return "loaded";
  return searching || exact ? "noMatch" : "none";
}
