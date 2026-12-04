import { type AdminSchemas, ApiError, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { ActionButton, DiffRows, type Selection, SelectionBar, Stack, Text, useFormat } from "@axiom/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { outcomeText } from "./approval-decision";
import { proposalTitle } from "./approval-detail";
import { diffOf } from "./approval-diff";
import { planBatch } from "./approvals";
import { runKeyed } from "./bulk-run";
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

function BulkDialog({ targets, onClose }: { targets: Approval[]; onClose: (changed: boolean) => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  const changed = useRef(false);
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
              <Text medium>{proposalTitle(t, format, one)}</Text>
              <DiffRows rows={diffOf(t, format, one)} />
            </Stack>
          ))}
        </Stack>
      }
      action={t("approvals.approveAction")}
      verdict
      read={() => ({})}
      send={async (_, { reason, key }) => {
        const outcome = await runKeyed(
          targets,
          key,
          (approval) => approval.id,
          (approval, itemKey) =>
            unwrapChange(
              adminApi.POST("/api/admin/v1/operations/approvals/{approval_id}/approve", {
                params: { path: { approval_id: approval.id }, header: { "Idempotency-Key": itemKey } },
                body: { reason },
              }),
            ).then((sent) => sent.data),
        );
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
function BulkResult({
  outcome: { done, failed },
}: {
  outcome: Awaited<ReturnType<typeof runKeyed<Approval, Approval>>>;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const errors = useErrors();
  return (
    <div role="status">
      {done.length > 0 ? (
        <>
          <Text>{t("approvals.board.bulk.done", { count: done.length })}</Text>
          <ul>
            {done.map(({ answer: one }) => (
              <li key={one.id}>
                {t("approvals.board.bulk.doneItem", {
                  name: proposalTitle(t, format, one),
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
                  name: proposalTitle(t, format, approval),
                  message:
                    error instanceof ApiError && error.code === "conflict"
                      ? t("approvals.conflict")
                      : errors.message(error),
                })}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
