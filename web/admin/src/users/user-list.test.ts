import { expect, it } from "vitest";
import { userFilterOf } from "./user-list";

// The users list's state filter is the address's (status), so a link that leaves it out, as ⌘K's does, lists every
// user and the one it opens is among them; anything else in the address is no filter.
it.each([
  [undefined, "all"],
  ["active", "active"],
  ["disabled", "disabled"],
  ["deactivated", "deactivated"],
  ["all", "all"],
  ["paused", "all"],
  [3, "all"],
])("reads status %s as %s", (status, filter) => {
  expect(userFilterOf(status)).toBe(filter);
});
