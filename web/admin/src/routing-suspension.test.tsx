// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import en from "./locales/en";
import { usePresetsHold } from "./routing-suspension";
import { renderInDom } from "./test-dom";

vi.mock("@axiom/api", async (importOriginal) =>
  (await import("./test-dom")).withAdminApi(importOriginal, {
    GET: vi.fn(() =>
      Promise.resolve({ data: { suspended: true, since: "2026-11-05T00:00:00Z" }, response: new Response() }),
    ),
  }),
);

// A control that changes presets must not look usable while the node would refuse the change.
it("disables a preset-changing control with the reason while presets are suspended", async () => {
  function Control() {
    return <button type="button" {...usePresetsHold()} />;
  }
  const { container, unmount } = await renderInDom(<Control />);
  const control = container.querySelector("button");
  await vi.waitFor(() => expect(control?.disabled).toBe(true));
  expect(control?.title).toBe(en.routingPresets.suspension.held);
  await unmount();
});
