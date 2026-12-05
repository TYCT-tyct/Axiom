// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { useEveryPage } from "./every-page";
import { renderInDom } from "./test-dom";

const query = (over: Partial<Parameters<typeof useEveryPage>[0]>) => ({
  hasNextPage: true,
  isFetching: false,
  isFetchNextPageError: false,
  fetchNextPage: vi.fn(async () => undefined),
  ...over,
});

function Reader({ q, enabled }: { q: Parameters<typeof useEveryPage>[0]; enabled?: boolean }) {
  useEveryPage(q, enabled);
  return null;
}

it.each([
  ["a next page is waiting", {}, true, 1],
  ["the last page is in", { hasNextPage: false }, true, 0],
  ["a page is already on its way", { isFetching: true }, true, 0],
  ["a retry is refetching the pages already read", { isFetching: true, isFetchNextPageError: false }, true, 0],
  ["the last page failed: not asked again in a loop", { isFetchNextPageError: true }, true, 0],
  ["the read is switched off", {}, false, 0],
])("asks for the next page only when it should: %s", async (_, over, enabled, calls) => {
  const q = query(over);
  const { unmount } = await renderInDom(<Reader q={q} enabled={enabled} />);
  expect(q.fetchNextPage).toHaveBeenCalledTimes(calls);
  await unmount();
});
