import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DataState, EmptyState, LoadingState, StateActionsProvider } from "./states";

const loaded = (data: string[]) => ({
  status: "success" as const,
  data,
  error: null,
  errorUpdatedAt: 0,
  refetch: () => {},
});
const pending = () => ({
  status: "pending" as const,
  data: undefined,
  error: null,
  errorUpdatedAt: 0,
  refetch: () => {},
});
const show = (data: string[]) => `${data.length} rows`;
const isEmpty = (data: string[]) => data.length === 0;

it.each([
  { case: "a page-level view keeps a level-one heading while loading", page: true },
  { case: "a section view leaves the heading to its page", page: false },
])("$case", ({ page }) => {
  const shown: ReactNode = DataState({ query: pending(), page, children: show });
  expect(isValidElement(shown) && shown.type === LoadingState).toBe(true);
  expect(isValidElement(shown) ? (shown.props as { page?: boolean }).page : undefined).toBe(page);
});

it.each([
  { case: "empty data, default empty state", data: [], empty: undefined, want: "EmptyState" },
  { case: "empty data, custom empty state", data: [], empty: "nothing yet", want: "nothing yet" },
  { case: "data", data: ["a"], empty: "nothing yet", want: "1 rows" },
])("$case", ({ data, empty, want }) => {
  const shown: ReactNode = DataState({ query: loaded(data), isEmpty, empty, children: show });
  expect(isValidElement(shown) && shown.type === EmptyState ? "EmptyState" : shown).toBe(want);
});

// An app's actions show under the shared states: the permission request under a refusal, the report under a failure
// with that failure's request ID; without a provider the states are as they were.
const failedQuery = (error: unknown) => ({ ...pending(), status: "error" as const, error });
const actions = { forbidden: <i>{"ask"}</i>, failed: (id: string | null) => <b>{`report ${id}`}</b> };
const view = (error: unknown) => <DataState query={failedQuery(error)}>{show}</DataState>;

it.each([
  { case: "a refusal", error: { status: 403, requestId: "r1" }, has: "<i>ask</i>", not: "report" },
  { case: "a failure with its request ID", error: { status: 500, requestId: "r1" }, has: "report r1", not: "ask" },
  { case: "a failure without one", error: new Error("x"), has: "report null", not: "ask" },
])("$case gets the app's own action", ({ error, has, not }) => {
  const html = renderToStaticMarkup(<StateActionsProvider value={actions}>{view(error)}</StateActionsProvider>);
  expect(html).toContain(has);
  expect(html).not.toContain(not);
});

it("shows no app action without a provider", () => {
  expect(renderToStaticMarkup(view({ status: 403, requestId: null }))).not.toContain("<i>ask</i>");
});
