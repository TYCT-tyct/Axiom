import { type AdminSchemas, type ApiError, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { ActionButton, DiffRows, type Selection, SelectionBar, Stack, Text, useFormat } from "@axiom/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { outcomeText } from "./approval-decision";
import { proposalTitle } from "./approval-detail";
import { diffOf } from "./approval-diff";
import { planBatch } from "./approvals";
import { explainStopped, outcomeOf, planOf, runPlan } from "./bulk-run";
import { ChangeDialog } from "./change";

type Approval = AdminSchemas["OperationsApproval"];

// The bar under the queue while some proposals are ticked (the design's 底部「一起批准」): one button that asks, in the usual
// change dialog, to approve the ticked ones that can be approved together. What is ticked is read from the list as it
// stands, so a proposal that was decided or lapsed since is not approved; ticks of another kind leave the button grey
// with the reason, as nothing is approved of a part of what was ticked.
export function BulkApprove({ rows, selection }: { rows: readonly Approval[]; selection: Selection }) {
  const { t } = useTranslation();
  // What the dialog is for is fixed when it is asked: the list refreshes once a change is made, and the proposals it was
  // made for must not turn into those left to do.
  const [asked, setAsked] = useState<Approval[]>();
  const plan = planBatch(rows, selection.keys);
  // A tick on a proposal that has left the list (decided elsewhere, lapsed) is let go, so the bar counts what it can do.
  const { keys, set } = selection;
  useEffect(() => {
    const gone = [...keys].filter((key) => !rows.some((one) => one.id === key));
    if (gone.length > 0) set(gone, false);
  }, [rows, keys, set]);
  return (
    <>
      <SelectionBar selection={selection} unit={t("approvals.board.bulk.unit")}>
        <ActionButton
          size="sm"
          variant="pri"
          disabled={plan.targets.length === 0}
          deniedReason={plan.mixed ? t("approvals.board.bulk.mixed") : undefined}
          onClick={() => setAsked(plan.targets)}
        >
          {t("approvals.board.bulk.action")}
        </ActionButton>
      </SelectionBar>
      {asked ? (
        <BulkDialog
          targets={asked}
          onClose={(changed) => {
            setAsked(undefined);
            if (changed) selection.clear();
          }}
        />
      ) : null}
    </>
  );
}

// A proposal in the lines of the dialog: its title and the end of its ID, so two grants of one amount to one account are
// told apart when one of them is refused.
function useNamed() {
  const { t } = useTranslation();
  const format = useFormat();
  return (approval: Approval) =>
    t("approvals.board.bulk.named", { name: proposalTitle(t, format, approval), id: approval.id.slice(-8) });
}

// The words for a proposal the server refused: its own for an approval decided or lapsed meanwhile, else the server's.
function useRefusal() {
  const { t } = useTranslation();
  const errors = useErrors();
  return (error: ApiError) => (error.code === "conflict" ? t("approvals.conflict") : errors.message(error));
}

function BulkDialog({ targets, onClose }: { targets: Approval[]; onClose: (changed: boolean) => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  const changed = useRef(false);
  const named = useNamed();
  const why = useRefusal();
  // The plan is made once, so a send again after a refusal that stopped it keeps its keys and does only the rest.
  const [plan] = useState(() => planOf<Approval, Approval>(targets));
  const kind = t(`approvals.risk.${(targets[0] as Approval).risk}`);
  return (
    <ChangeDialog
      title={t("approvals.board.bulk.title", { count: targets.length })}
      // One dialog is one change of these proposals; another picking is another change, so an unsettled try is not met again.
      operation={`approve-operations-approval:bulk:${targets
        .map((one) => one.id)
        .toSorted()
        .join(",")}`}
      intro={
        <Stack gap={12}>
          <p>{t("approvals.board.bulk.intro", { count: targets.length, kind })}</p>
          {targets.map((one) => (
            <Stack key={one.id} gap={4}>
              <Text medium>{named(one)}</Text>
              <DiffRows rows={diffOf(t, format, one)} />
            </Stack>
          ))}
        </Stack>
      }
      action={t("approvals.approveAction")}
      verdict
      read={() => ({})}
      explain={(error) => explainStopped<Approval>(t, error, named, why)}
      send={async (_, { reason }) => {
        await runPlan(
          plan,
          (approval) => approval.id,
          (approval, key) =>
            unwrapChange(
              adminApi.POST("/api/admin/v1/operations/approvals/{approval_id}/approve", {
                params: { path: { approval_id: approval.id }, header: { "Idempotency-Key": key } },
                body: { reason },
              }),
            ),
        );
        const outcome = outcomeOf(plan, (approval) => approval.id);
        changed.current = outcome.done.length > 0;
        return { data: outcome, replayed: false };
      }}
      done={(outcome) => <BulkResult outcome={outcome} />}
      onClose={() => onClose(changed.current)}
    />
  );
}

// What the batch did, proposal by proposal: those approved with what became of each (an approval can be recorded while
// its operation does not run), then those the server refused with its reason in plain words.
function BulkResult({ outcome: { done, failed } }: { outcome: ReturnType<typeof outcomeOf<Approval, Approval>> }) {
  const { t } = useTranslation();
  const named = useNamed();
  const why = useRefusal();
  // What was approved is counted from what the server answered: a proposal can come back canceled (the credential that
  // asked is gone) or approved but not run, and is told on its own line, not counted as approved.
  const approved = done.filter(({ answer }) => answer.state === "approved").length;
  return (
    <div role="status">
      {done.length > 0 ? (
        <>
          {approved > 0 ? <Text>{t("approvals.board.bulk.done", { count: approved })}</Text> : null}
          <ul>
            {done.map(({ answer: one }) => (
              <li key={one.id}>
                {t("approvals.board.bulk.doneItem", {
                  name: named(one),
                  outcome: outcomeText(t, one),
                })}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {failed.length > 0 ? (
        <>
          <Text tone="muted">{t("approvals.board.bulk.failed")}</Text>
          <ul>
            {failed.map(({ item: approval, error }) => (
              <li key={approval.id}>
                {t("approvals.board.bulk.failedItem", {
                  name: named(approval),
                  message: why(error),
                })}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
