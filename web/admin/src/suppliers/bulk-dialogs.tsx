import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog } from "../change";
import type { Line } from "../lines";
import { type Plan, planOf, runPlan } from "./bulk";
import { type BulkAction, bulkActions } from "./upstream";

type Supplier = AdminSchemas["Supplier"];
type Checks = AdminSchemas["CredentialCheckList"];

const idOf = (supplier: Supplier) => supplier.id;
const header = (key: string) => ({ "Idempotency-Key": key });
const statusOf = (supplier: Supplier, status: "active" | "paused", reason: string, key: string) =>
  unwrapChange(
    adminApi.PUT("/api/admin/v1/suppliers/{supplier_id}/status", {
      params: { path: { supplier_id: supplier.id }, header: header(key) },
      body: { status, reason },
    }),
  );

const sends = {
  sync: (supplier: Supplier, reason: string, key: string) =>
    unwrapChange(
      adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/sync-requests", {
        params: { path: { supplier_id: supplier.id }, header: header(key) },
        body: { reason },
      }),
    ),
  test: (supplier: Supplier, reason: string, key: string) =>
    unwrapChange(
      adminApi.POST("/api/admin/v1/supplier-credentials/tests", {
        params: { header: header(key) },
        body: { supplier_id: supplier.id, reason },
      }),
    ),
  pause: (supplier: Supplier, reason: string, key: string) => statusOf(supplier, "paused", reason, key),
} satisfies Record<BulkAction, (supplier: Supplier, reason: string, key: string) => Promise<unknown>>;

export const targetsOf = (action: BulkAction, picked: readonly Supplier[]) => picked.filter(bulkActions[action]);

type Props = {
  action: BulkAction;
  // The accounts picked, or every account for 全部同步 (all).
  picked: readonly Supplier[];
  all?: boolean;
  // For a pause: the lines and their share of the last day's calls, to say what moves elsewhere; none without the
  // monitor.
  lines?: readonly Line[];
  shareOf?: (supplier: Supplier) => number;
  onDone: () => void;
  onClose: () => void;
};

// BulkDialog is one action of the upstream list's selection bar, or 全部同步 (adA_supBulk, adA_supSyncAll): one
// ChangeDialog that sends it to every picked account it applies to, names the ones it does not, and says in its toast
// how many were done and how many the server turned down. It is opened only when the action applies to one at least
// (targetsOf); otherwise the page says so in a toast, as the design does.
export function BulkDialog({ action, picked, all = false, lines = [], shareOf, onDone, onClose }: Props) {
  const { t } = useTranslation();
  // The accounts as they were when the dialog opened: a refresh underneath does not change what the person confirms.
  const [{ targets, left }] = useState(() => {
    const to = targetsOf(action, picked);
    return { targets: to, left: picked.filter((supplier) => !to.includes(supplier)) };
  });
  const names = (of: readonly Supplier[]) => of.map((supplier) => supplier.name).join("、");
  const count = targets.length;
  const share = shareOf ? targets.reduce((sum, supplier) => sum + shareOf(supplier), 0) : undefined;
  const taking = lines.filter((line) => line.usable && targets.some((supplier) => supplier.id === line.supplier.id));
  const risky = action === "pause" && share !== undefined && share >= 0.5;
  const said = (plan: Plan<Supplier, unknown>) => {
    onDone();
    const done = plan.answers.size;
    const checks = action === "test" ? tested(plan as Plan<Supplier, Checks>) : {};
    const words = t(`upstream.bulk.${action}.done`, { count: done, ...checks });
    return plan.refused.size > 0 ? t("upstream.bulk.refused", { words, count: plan.refused.size }) : words;
  };
  return (
    <ChangeDialog
      operation={`suppliers-${action}:${targets.map(idOf).join(",")}`}
      title={all ? t("upstream.bulk.syncAll") : t(`upstream.bulk.${action}.title`, { count })}
      intro={
        all ? (
          <p>{t("upstream.bulk.sync.allBody", { count })}</p>
        ) : (
          <>
            <p>{names(targets)}</p>
            {left.length > 0 ? (
              <p>{t(`upstream.bulk.${action}.left`, { names: names(left), count: left.length })}</p>
            ) : null}
          </>
        )
      }
      diff={
        action === "pause"
          ? [
              {
                label: t("upstream.bulk.pause.lines"),
                before: t("upstream.bulk.pause.count", { count: taking.length }),
                after: t("upstream.bulk.pause.count", { count: 0 }),
              },
            ]
          : undefined
      }
      warn={
        action !== "pause"
          ? undefined
          : share === undefined
            ? t("upstream.bulk.pause.moves")
            : `${t("upstream.bulk.pause.share", { share: Math.round(share * 100) })}${risky ? t("upstream.bulk.pause.half") : ""}`
      }
      action={t(`upstream.bulk.${action}.action`)}
      danger={risky}
      read={() => planOf<Supplier>(targets)}
      send={(plan, { reason }) => runPlan(plan, idOf, (supplier, key) => sends[action](supplier, reason, key))}
      done={() => null}
      toast={said}
      undo={action === "pause" ? resume : undefined}
      onClose={onClose}
    />
  );
}

// What the credentials of the accounts tested came to, for the test's toast.
function tested(plan: Plan<Supplier, Checks>) {
  const checks = [...plan.answers.values()].flatMap((answer) => answer?.data ?? []);
  const outcome = (of: AdminSchemas["CredentialCheck"]["outcome"]) => checks.filter((c) => c.outcome === of).length;
  return { passed: outcome("passed"), failed: outcome("failed"), other: outcome("inconclusive") };
}

// The inverse of a pause: every account it paused taken back in, each under a key of its own. One the server turns down
// fails the undo, which then says it may not all be undone.
async function resume(paused: Plan<Supplier, unknown>, { reason }: { reason: string }) {
  const back = planOf(paused.steps.map((step) => step.item).filter((supplier) => paused.answers.has(supplier.id)));
  const out = await runPlan(back, idOf, (supplier, key) => statusOf(supplier, "active", reason, key));
  if (out.data.refused.size > 0) throw new Error("not every account was resumed");
}
