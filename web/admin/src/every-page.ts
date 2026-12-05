import { useEffect } from "react";

// fetchesMore says whether a paged read asks for its next page: only while one may still come, none is already on its
// way, and the last one did not fail. A failed page is not asked for again from an effect: the query has already used
// its retries, and asking again would loop on the same cursor; the page shows the failure with its own retry.
export function fetchesMore(more: boolean, fetching: boolean, failed: boolean): boolean {
  return more && !fetching && !failed;
}

type Paged = {
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};

// useEveryPage reads every page of an infinite query, for what needs the whole list (a count, a sum, the lines' names),
// stopping at a page that failed (fetchesMore). It waits for any read of the query, not only a next page: a retry after a
// failed page refetches the pages already read, and asking for the next one then would cancel that retry.
export function useEveryPage(query: Paged, enabled = true) {
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (fetchesMore(enabled && hasNextPage, isFetching, isFetchNextPageError)) void fetchNextPage();
  }, [enabled, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
}
