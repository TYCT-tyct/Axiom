// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { i18n, renderInDom } from "../test-dom";
import { Classes } from "./source-classes";

vi.mock("@axiom/app", async (importOriginal) => (await import("../test-dom")).signedIn(importOriginal));

// A class may be called "new": its row opens its editor, not the one that creates a class.
it("edits a class whose slug is new", async () => {
  const cls = {
    slug: "new",
    name: "New supply",
    name_zh: "",
    description: "",
    position: 500,
    fallback: false,
    system: false,
    revision: 3,
    updated_at: "2026-11-03T00:00:00Z",
    rules: { match: "all" as const, conditions: [] },
  };
  const { container, unmount } = await renderInDom(<Classes classes={[cls]} />);
  await act(async () => {
    (container.querySelector("tbody tr") as HTMLElement).click();
  });
  expect(document.body.textContent).toContain(i18n.t("sourceClasses.editTitle", { name: "New supply" }));
  expect(document.querySelector('input[name="slug"]')).toBeNull();
  await unmount();
});
