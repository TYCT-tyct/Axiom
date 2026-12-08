import type { AdminSchemas } from "@axiom/api";
import { LoadMore } from "@axiom/app";
import { DataTable } from "@axiom/boards/ds";
import { Cluster, DataState, EmptyState, SegmentedControl, TextLink, Tooltip } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AgentState } from "../approval-agent";
import { ApprovalState, Minute, useNow } from "../approval-parts";
import { Waiting } from "../approval-queue";
import { decidable, targetName, waitingFigure } from "../approvals";
import { PageBody } from "../parts";
import { approvalsQuery } from "../queries";

type Approval = AdminSchemas["OperationsApproval"];

// 审批, the board's approvals: what the operations agent asked for that waits for a decision is a queue with the open
// proposal beside it, where low-risk proposals of one kind can be ticked and approved together (approval-queue.tsx);
// the ones already decided are a table, each leading to the approval's own page, where everything the server read of
// it is. At the head, the segments and the agent's state.
export default function Approvals() {
  const { t } = useTranslation();
  const { state, view } = useSearch({ from: "/app/approvals" });
  const navigate = useNavigate();
  const done = view === "done" || (state !== undefined && state !== "pending");
  const waiting = useInfiniteQuery(approvalsQuery("pending"));
  const figure = waitingFigure(
    waiting.data?.pages.flatMap((page) => page.data),
    waiting.hasNextPage,
  );
  // A count is only said once a page was read, and as a floor while more pages exist.
  const waitingLabel = figure
    ? t(figure.atLeast ? "approvals.board.waitingAtLeast" : "approvals.board.waiting", { count: figure.count })
    : t("approvals.board.waitingUnknown");
  return (
    <PageBody route="approvals" title={t("shell.nav.approvals")}>
      <Cluster justify="between">
        <SegmentedControl
          label={t("approvals.board.viewLabel")}
          value={done ? "done" : "waiting"}
          options={[
            { value: "waiting", label: waitingLabel },
            { value: "done", label: t("approvals.board.done") },
          ]}
          onChange={(next) =>
            navigate({ to: "/approvals", search: { state: undefined, view: next === "done" ? "done" : undefined } })
          }
        />
        <AgentState />
      </Cluster>
      {done ? <Decided state={state} /> : <Waiting />}
    </PageBody>
  );
}

// The columns of the decided approvals: the proposal leads to its own page, the result is where it stands now.
function useColumns(now: number) {
  const { t } = useTranslation();
  return [
    {
      key: "proposal",
      header: t("approvals.board.col.proposal"),
      cell: (approval: Approval) => (
        <TextLink>
          <Link to="/approvals/$approvalId" params={{ approvalId: approval.id }}>
            {targetName(approval)?.name ?? approval.target.id.slice(0, 8)}
          </Link>
        </TextLink>
      ),
    },
    {
      key: "kind",
      header: t("approvals.board.col.kind"),
      cell: (approval: Approval) => t(`approvals.risk.${approval.risk}`),
    },
    {
      key: "asked",
      header: t("approvals.board.col.asked"),
      muted: true,
      cell: (approval: Approval) => <Minute at={approval.requested_at} />,
    },
    {
      key: "result",
      header: t("approvals.board.col.result"),
      cell: (approval: Approval) => <ApprovalState approval={approval} now={now} />,
    },
    {
      key: "by",
      header: t("approvals.board.col.by"),
      muted: true,
      cell: (approval: Approval) => approval.decided_by ?? "—",
    },
    {
      key: "note",
      header: t("approvals.board.col.note"),
      muted: true,
      cell: (approval: Approval) => (approval.decision_reason ? <Tooltip text={approval.decision_reason} /> : "—"),
    },
  ];
}

// The approvals already decided, or lapsed, newest first, narrowed to one state when the address names it.
function Decided({ state }: { state: Approval["state"] | undefined }) {
  const { t } = useTranslation();
  const query = useInfiniteQuery(approvalsQuery(state === "pending" ? undefined : state));
  const columns = useColumns(useNow());
  const rows = (query.data?.pages.flatMap((page) => page.data) ?? []).filter(
    (one) => one.state !== "pending" || !decidable(one),
  );
  return (
    <>
      <DataState
        query={query}
        isEmpty={() => rows.length === 0}
        empty={<EmptyState title={t("approvals.board.noneDoneTitle")}>{t("approvals.board.noneDoneBody")}</EmptyState>}
      >
        {() => (
          <DataTable
            label={t("approvals.board.done")}
            rows={rows}
            rowKey={(approval) => approval.id}
            columns={columns}
          />
        )}
      </DataState>
      <LoadMore list={query} />
    </>
  );
}
