import type { AdminSchemas } from "@axiom/api";
import { LoadMore } from "@axiom/app";
import { AdminCard as Card, DataTable } from "@axiom/boards/ds";
import { DataState, EmptyState, Grid, type Selection, Stack, Text, useFormat, useSelection } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { BulkApprove } from "./approval-bulk";
import { type Decision, DecisionDialog } from "./approval-decision";
import { KindLevel, OpenProposal, proposalTitle } from "./approval-detail";
import { Minute, useNow } from "./approval-parts";
import { decidable, kindOf, levelOf, minutesLeft } from "./approvals";
import { approvalsQuery } from "./queries";

type Approval = AdminSchemas["OperationsApproval"];

// The width from which the grid of two columns holds (Grid's own fold), and so the queue has its proposal beside it;
// under it the proposal opens in a drawer from the bottom or the right.
const desktopQuery = "(min-width: 1100px)";

function useDesktop() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(desktopQuery);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(desktopQuery).matches,
    () => true,
  );
}

// The columns of a queue's table: the proposal leads (it holds text only, as the row's own button), then its class and
// risk in small words, when it was asked, and how long it has left.
function useColumns(now: number) {
  const { t } = useTranslation();
  const format = useFormat();
  return [
    {
      key: "proposal",
      header: t("approvals.board.col.proposal"),
      cell: (approval: Approval) => (
        <Text as="span" medium>
          {proposalTitle(t, format, approval)}
        </Text>
      ),
    },
    {
      key: "kind",
      header: t("approvals.board.col.kind"),
      cell: (approval: Approval) => <KindLevel approval={approval} />,
    },
    {
      key: "asked",
      header: t("approvals.board.col.asked"),
      muted: true,
      from: "md" as const,
      cell: (approval: Approval) => <Minute at={approval.requested_at} />,
    },
    {
      key: "expires",
      header: t("approvals.board.col.expires"),
      muted: true,
      cell: (approval: Approval) => t("approvals.expiresIn", { count: minutesLeft(approval, now) }),
    },
  ];
}

// The proposals that can be approved together: low risk, of one kind, at least two of them (one alone is just decided).
// The rest are decided one by one.
function partition(rows: readonly Approval[]) {
  const byKind = new Map<string, Approval[]>();
  for (const one of rows.filter((one) => levelOf(one) === "low")) {
    byKind.set(kindOf(one), [...(byKind.get(kindOf(one)) ?? []), one]);
  }
  const groups = [...byKind.values()].filter((group) => group.length > 1);
  const together = new Set(groups.flat());
  return { groups, rest: rows.filter((one) => !together.has(one)) };
}

// The queue of what waits (the design's 审批, left): a table of the proposals that can be approved together for each kind,
// ticked, then one of those that are decided one by one. On a wide window the open proposal is beside it, the first until
// another is opened; on a tablet or phone it opens in a drawer. A decision folds into the list once the server has taken it.
export function Waiting() {
  const { t } = useTranslation();
  const query = useInfiniteQuery(approvalsQuery("pending"));
  const now = useNow();
  const desktop = useDesktop();
  const selection = useSelection("pending");
  const [openId, setOpenId] = useState<string>();
  const [deciding, setDeciding] = useState<{ kind: Decision; approval: Approval }>();
  const rows = (query.data?.pages.flatMap((page) => page.data) ?? []).filter(decidable);
  const { groups, rest } = partition(rows);
  const ordered = [...groups.flat(), ...rest];
  const opened = ordered.find((one) => one.id === openId);
  const shown = desktop ? (opened ?? ordered[0]) : opened;
  const decide = (approval: Approval) => (kind: Decision) => setDeciding({ kind, approval });
  return (
    <>
      <DataState
        query={query}
        // Rows still to read are not none: with more pages, the page says nothing is waiting only when it has read them all.
        isEmpty={() => rows.length === 0 && !query.hasNextPage}
        empty={<EmptyState title={t("approvals.board.noneTitle")}>{t("approvals.board.noneBody")}</EmptyState>}
      >
        {() => {
          const queue = (
            <Queue groups={groups} rest={rest} now={now} shown={shown} selection={selection} onOpen={setOpenId} />
          );
          return desktop && shown ? (
            <Grid columns="2:1">
              {queue}
              <OpenProposal approval={shown} now={now} onDecide={decide(shown)} />
            </Grid>
          ) : (
            queue
          );
        }}
      </DataState>
      <LoadMore list={query} />
      <BulkApprove rows={rows} selection={selection} />
      {!desktop && shown ? (
        <OpenProposal drawer approval={shown} now={now} onDecide={decide(shown)} onClose={() => setOpenId(undefined)} />
      ) : null}
      {deciding ? (
        <DecisionDialog
          kind={deciding.kind}
          approval={deciding.approval}
          decided={() => setOpenId(undefined)}
          onClose={() => setDeciding(undefined)}
        />
      ) : null}
    </>
  );
}

function Queue({
  groups,
  rest,
  now,
  shown,
  selection,
  onOpen,
}: {
  groups: Approval[][];
  rest: Approval[];
  now: number;
  shown: Approval | undefined;
  selection: Selection;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const columns = useColumns(now);
  const table = (rows: Approval[], label: string, tick: boolean) => (
    <DataTable
      label={label}
      rows={rows}
      rowKey={(approval) => approval.id}
      columns={columns}
      selected={shown?.id}
      onOpen={(approval) => onOpen(approval.id)}
      select={tick ? { selection, label: (approval) => proposalTitle(t, format, approval) } : undefined}
    />
  );
  return (
    <Stack gap={16}>
      {groups.map((group) => {
        const kind = t(`approvals.risk.${(group[0] as Approval).risk}`);
        return (
          <Card
            key={kindOf(group[0] as Approval)}
            title={t("approvals.board.queue.batch", { kind })}
            lede={t("approvals.board.queue.batchHint")}
            layout="table"
          >
            {table(group, kind, true)}
          </Card>
        );
      })}
      {rest.length > 0 ? (
        <Card title={groups.length > 0 ? t("approvals.board.queue.single") : undefined} layout="table">
          {table(rest, t("approvals.board.queue.label"), false)}
        </Card>
      ) : null}
    </Stack>
  );
}
