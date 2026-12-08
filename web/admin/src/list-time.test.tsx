// @vitest-environment jsdom
import { setViewerTimeZone } from "@axiom/ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ListTime } from "./parts";
import { renderInDom } from "./test-dom";

const now = new Date("2026-12-06T08:00:00Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  setViewerTimeZone("UTC");
});
afterEach(() => {
  vi.useRealTimers();
  setViewerTimeZone(undefined);
});

const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();

// A list writes the last hour in words and anything else as a date and a clock; the title keeps the whole moment.
it.each([
  [0, "just now"],
  [8, "8 min ago"],
  [59, "59 min ago"],
  [60, "Dec 6 07:00"],
  [60 * 24 * 14, "Nov 22 08:00"],
  [-5, "Dec 6 08:05"],
])("writes a moment %i minutes ago as %s", async (minutes, text) => {
  const { container, unmount } = await renderInDom(<ListTime at={at(minutes)} />);
  const time = container.querySelector("time");
  expect(time?.textContent).toBe(text);
  expect(time?.getAttribute("title")).toMatch(/^[A-Z][a-z]{2} \d{1,2}, 2026, \d\d:\d\d:\d\d /);
  await unmount();
});

it("writes a dash for no moment", async () => {
  const { container, unmount } = await renderInDom(<ListTime at={undefined} />);
  expect(container.textContent).toBe("—");
  await unmount();
});
