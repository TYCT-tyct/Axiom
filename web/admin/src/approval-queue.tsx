import type { AdminSchemas } from "@axiom/api";
import { LoadMore } from "@axiom/app";
import { DataState, EmptyState, PickBox, type Selection, useFormat, useSelection } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ApprovalCard, ApprovalQueue, ApprovalSplit } from "../../packages/boards/src/ds-admin-approval";
import { BulkApprove } from "./approval-bulk";
import { type Decision, DecisionDialog } from "./approval-decision";
import { OpenProposal, proposalTitle } from "./approval-detail";
import { useNow } from "./approval-parts";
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

// The queue of what waits (the design's 审批, left): a card for each proposal, the ones that can be approved together
// first with a tick, then those that are decided one by one. On a wide window the open proposal is beside it, the first until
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
          return (
            <ApprovalSplit queue={queue}>
              {desktop && shown ? <OpenProposal approval={shown} now={now} onDecide={decide(shown)} /> : null}
            </ApprovalSplit>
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
  const { t: common } = useTranslation("common");
  const format = useFormat();
  const together = new Set(groups.flat());
  return (
    <ApprovalQueue
      label={t("approvals.board.queue.label")}
      hint={groups.length > 0 ? t("approvals.board.queue.batchHint") : undefined}
    >
      {[...groups.flat(), ...rest].map((approval) => {
        const level = levelOf(approval);
        const title = proposalTitle(t, format, approval);
        return (
          <ApprovalCard
            key={approval.id}
            tick={
              together.has(approval) ? (
                <PickBox
                  checked={selection.keys.has(approval.id)}
                  label={common("selection.pick", { name: title })}
                  onChange={() => selection.toggle(approval.id)}
                />
              ) : undefined
            }
            open={shown?.id === approval.id}
            picked={selection.keys.has(approval.id)}
            kind={t(`approvals.risk.${approval.risk}`)}
            level={t(`approvals.board.level.${level}`)}
            tone={level}
            title={title}
            meta={t("approvals.board.queue.meta", {
              asked: format.shortDateTime(new Date(approval.requested_at)),
              left: t("approvals.expiresIn", { count: minutesLeft(approval, now) }),
            })}
            onOpen={() => onOpen(approval.id)}
          />
        );
      })}
    </ApprovalQueue>
  );
}
