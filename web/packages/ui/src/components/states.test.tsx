import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DataState, StateActionsProvider } from "./states";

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

// While the first moments pass nothing is drawn, but a page keeps its level-one heading, so it is never a page without one.
it.each([
  { case: "a page-level view keeps a level-one heading while loading", page: true, heading: true },
  { case: "a section view leaves the heading to its page", page: false, heading: false },
])("$case", ({ page, heading }) => {
  const html = renderToStaticMarkup(
    <DataState query={pending()} page={page}>
      {show}
    </DataState>,
  );
  expect(html.includes("<h1")).toBe(heading);
  expect(html).not.toContain("rows");
});

it.each([
  { case: "empty data, default empty state", data: [], empty: undefined, want: "state.emptyTitle" },
  { case: "empty data, custom empty state", data: [], empty: "nothing yet", want: "nothing yet" },
  { case: "data", data: ["a"], empty: "nothing yet", want: "1 rows" },
])("$case", ({ data, empty, want }) => {
  const html = renderToStaticMarkup(
    <DataState query={loaded(data)} isEmpty={isEmpty} empty={empty}>
      {show}
    </DataState>,
  );
  expect(html).toContain(want);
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
