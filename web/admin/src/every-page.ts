import { useEffect } from "react";

// fetchesMore says whether a paged read asks for its next page: only while one may still come, none is already on its
// way, and the last one did not fail. A failed page is not asked for again from an effect: the query has already used
// its retries, and asking again would loop on the same cursor; the page shows the failure with its own retry.
export function fetchesMore(more: boolean, fetching: boolean, failed: boolean): boolean {
  return more && !fetching && !failed;
}

type Paged = {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};

// useEveryPage reads every page of an infinite query, for what needs the whole list (a count, a sum, the lines' names),
// stopping at a page that failed (fetchesMore).
export function useEveryPage(query: Paged, enabled = true) {
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (fetchesMore(enabled && hasNextPage, isFetchingNextPage, isFetchNextPageError)) void fetchNextPage();
  }, [enabled, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
}
