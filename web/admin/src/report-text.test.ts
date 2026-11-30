import { expect, it } from "vitest";
import { pageLabelKey } from "./nav";
import { reportText } from "./report-text";

it.each([
  { path: "/approvals", want: "shell.nav.approvals" },
  { path: "/alert-events", want: "shell.also.alerts" },
  { path: "/approvals/$approvalId", want: "shell.nav.approvals" },
  { path: "/nowhere", want: undefined },
])("names the page at $path for a person", ({ path, want }) => {
  expect(pageLabelKey(path)).toBe(want);
});

it.each([
  {
    case: "with a request ID and a note",
    id: "req-1",
    note: " it spun ",
    want: "页面：审批\n请求 ID：req-1\n账号：a@b.c\n时间：T\n当时在做什么：it spun",
  },
  { case: "without either", id: null, note: "", want: "页面：审批\n账号：a@b.c\n时间：T" },
])("writes the report $case", ({ id, note, want }) => {
  const rows = [["页面", "审批"], ...(id ? [["请求 ID", id] as const] : []), ["账号", "a@b.c"], ["时间", "T"]] as const;
  expect(reportText(rows, "当时在做什么", note)).toBe(want);
});
