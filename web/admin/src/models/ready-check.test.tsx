// @vitest-environment jsdom
import { expect, it } from "vitest";
import { renderInDom } from "../test-dom";
import { ReadyCheck } from "./dialogs";

// A listing check says its outcome in words, not by the colour of a dot alone (WCAG 1.4.1), and a failing check does not
// read as satisfied: "at least one reference price" is the requirement, "Not passed" is where it stands.
it.each([
  [true, "Passed: It has at least one reference price"],
  [false, "Not passed: It has at least one reference price"],
])("a check that is %s reads %s", async (ok, words) => {
  const { container, unmount } = await renderInDom(<ReadyCheck check={{ key: "priced", ok }} />);
  expect(container.textContent).toBe(words);
  await unmount();
});
