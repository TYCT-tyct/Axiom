import { expect, it } from "vitest";
import { holdsRole, type User, userFilterOf } from "./user-list";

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

// The platform roles tab lists those who hold a role among the users loaded; one whose roles the node does not say is not
// listed as having none.
it.each([
  [["admin"], true],
  [["support", "viewer"], true],
  [[], false],
  [undefined, true],
])("takes platform roles %j as holding one: %s", (platform_roles, holds) => {
  expect(holdsRole({ platform_roles } as User)).toBe(holds);
});
