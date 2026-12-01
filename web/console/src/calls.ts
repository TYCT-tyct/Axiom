import { consoleApi, type Schemas, unwrap } from "@axiom/api";
import type { CallFilters } from "./queries";

// callsCsv is the account's calls as the server gives them: comma-separated text with the same filters as the list,
// from one snapshot, at most 31 days and ten thousand rows.
// fell_back and slower_than_ms narrow the list only; the export and the summary do not take them.
export function withoutListFilters({ fell_back: _, slower_than_ms: __, ...query }: CallFilters) {
  return query;
}

export const callsCsv = (filters: CallFilters, signal: AbortSignal) =>
  unwrap(
    consoleApi.GET("/api/console/v1/calls/export", {
      params: { query: withoutListFilters(filters) },
      parseAs: "text",
      signal,
    }),
  );

// The filename uses today's UTC date, like the statement's export.
export function callsName(now = new Date()) {
  return `calls-${now.toISOString().slice(0, 10)}.csv`;
}

// filtersUnsupported detects a node that ignores the filters added with the report endpoints. status, fell_back and
// slower_than_ms have echoes on every page; key, workspace and request ID have none, so the rows themselves must prove the filter
// was applied. An empty page is not evidence of a wrong filter (and shows no wrong row), so it is left to the server.
export function filtersUnsupported(filters: CallFilters, pages: Schemas["CallList"][]) {
  const { status, fell_back, slower_than_ms, key_id, workspace_id, request_id } = filters;
  if (!status && !fell_back && !slower_than_ms && !key_id && !workspace_id && !request_id) {
    return false;
  }
  return pages.some((page) => echoDiffers(page, filters) || page.data.some((call) => rowDiffers(call, filters)));
}

// echoDiffers: the page names a filter other than the one asked for, or none where one was asked.
function echoDiffers(page: Schemas["CallList"], { status, fell_back, slower_than_ms }: CallFilters) {
  return (
    (status && page.status_filter !== status) ||
    (fell_back && page.fell_back_filter !== true) ||
    (slower_than_ms && page.slower_than_ms_filter !== slower_than_ms)
  );
}

// rowDiffers: a row the filters should have left out.
function rowDiffers(call: Schemas["Call"], filters: CallFilters) {
  const { status, fell_back, slower_than_ms } = filters;
  return (
    (status !== undefined && (call.error_kind !== "") !== (status === "error")) ||
    (fell_back && (call.attempt_count ?? 0) <= 1) ||
    (slower_than_ms !== undefined && call.latency_ms <= slower_than_ms) ||
    ownerDiffers(call, filters)
  );
}

function ownerDiffers(call: Schemas["Call"], { key_id, workspace_id, request_id }: CallFilters) {
  return (
    (key_id !== undefined && call.key_id !== key_id) ||
    (workspace_id !== undefined && call.workspace_id !== workspace_id) ||
    (request_id !== undefined && call.id !== request_id)
  );
}
