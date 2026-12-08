import { type AdminSchemas, adminApi, unwrap, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { explainStopped, type Plan, planOf, runPlan } from "../bulk-run";
import { ChangeDialog } from "../change";
import type { useTrafficRead } from "./parts";
import { type BulkAction, bulkActions, halfOrMore, tallyChecks } from "./upstream";

type Supplier = AdminSchemas["Supplier"];
type Checks = AdminSchemas["CredentialCheckList"];
type Traffics = NonNullable<ReturnType<typeof useTrafficRead>["traffic"]>;

const idOf = (supplier: Supplier) => supplier.id;
const header = (key: string) => ({ "Idempotency-Key": key });
const statusOf = (supplier: Supplier, status: "active" | "paused", reason: string, key: string) =>
  unwrapChange(
    adminApi.PUT("/api/admin/v1/suppliers/{supplier_id}/status", {
      params: { path: { supplier_id: supplier.id }, header: header(key) },
      body: { status, reason },
    }),
  );

// The server answers a pause of an account already paused as it does one it made, so the run reads the account before
// its first try (found: whether it was in use then) and takes for its own only the ones it found in use: those are all
// its undo puts back. The read is kept across the sends again of the same plan, so a pause done whose answer was lost
// still counts as this run's.
type Paused = { changed: boolean };
type Found = Map<string, boolean>;
async function pauseOne(supplier: Supplier, reason: string, key: string, found: Found) {
  if (!found.has(supplier.id)) {
    const read = await unwrap(
      adminApi.GET("/api/admin/v1/suppliers/{supplier_id}", { params: { path: { supplier_id: supplier.id } } }),
    );
    found.set(supplier.id, bulkActions.pause(read.supplier));
  }
  if (!found.get(supplier.id)) return { data: { changed: false } satisfies Paused, replayed: false };
  const sent = await statusOf(supplier, "paused", reason, key);
  return { data: { changed: true } satisfies Paused, replayed: sent.replayed };
}

const sends = {
  sync: (supplier: Supplier, reason: string, key: string) =>
    unwrapChange(
      adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/sync-requests", {
        params: { path: { supplier_id: supplier.id }, header: header(key) },
        body: { reason },
      }),
    ),
  // Removing is for good (RemoveDialog): the account leaves routing and its login and keys' ciphertext are cleared.
  remove: (supplier: Supplier, reason: string, key: string) =>
    unwrapChange(
      adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/removal", {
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
} satisfies Partial<Record<BulkAction, (supplier: Supplier, reason: string, key: string) => Promise<unknown>>>;

export const targetsOf = (action: BulkAction, picked: readonly Supplier[]) => picked.filter(bulkActions[action]);

type Props = {
  action: BulkAction;
  // The accounts picked, or every account for 全部同步 (all).
  picked: readonly Supplier[];
  all?: boolean;
  // For a pause: how many lines of an account take traffic (unknown while its detail is read), and the last day's
  // calls; none without the monitor.
  linesOf?: (supplier: Supplier) => number | undefined;
  traffic?: Traffics;
  // Told the IDs the server turned down once the change is done, which stay picked.
  onDone: (refused: string[]) => void;
  onClose: () => void;
};

// BulkDialog is one action of the upstream list's selection bar, or 全部同步 (adA_supBulk, adA_supSyncAll): one
// ChangeDialog that sends it to every picked account it applies to, names the ones it does not, and says in its toast
// what was done and which accounts the server turned down, each with why. It is opened only when the action applies to
// one at least (targetsOf); otherwise the page says so in a toast, as the design does.
export function BulkDialog({ action, picked, all = false, linesOf, traffic, onDone, onClose }: Props) {
  const { t } = useTranslation();
  const errors = useErrors();
  // The accounts as they were when the dialog opened: a refresh underneath does not change what the person confirms.
  const [{ targets, left }] = useState(() => {
    const to = targetsOf(action, picked);
    return { targets: to, left: picked.filter((supplier) => !to.includes(supplier)) };
  });
  // The plan is made once, so a send again after a refusal that stopped it keeps its keys and does only the rest.
  const [plan] = useState(() => planOf<Supplier>(targets));
  const [found] = useState<Found>(() => new Map());
  const send = (supplier: Supplier, reason: string, key: string) =>
    action === "pause" ? pauseOne(supplier, reason, key, found) : sends[action](supplier, reason, key);
  const names = (of: readonly Supplier[]) => of.map((supplier) => supplier.name).join("、");
  const count = targets.length;
  // A removal takes the accounts out of routing as a pause does, and for good: it shows the same lines and traffic, and
  // asks for the count typed, as a single removal asks for the name.
  const removal = action === "remove";
  const pause = action === "pause" || removal ? pauseOf(t, targets, linesOf, traffic) : undefined;
  const said = (plan: Plan<Supplier, unknown>, replayed: boolean) => {
    onDone([...plan.refused.keys()]);
    return told(t, errors, action, targets, plan, replayed);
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
      diff={pause?.diff}
      warn={removal ? t("upstream.bulk.remove.body") : pause?.warn}
      action={t(`upstream.bulk.${action}.action`)}
      danger={removal || pause?.risky}
      confirm={removal ? t("upstream.bulk.remove.confirm", { count }) : undefined}
      read={() => plan}
      send={(sent, { reason }) => runPlan(sent, idOf, (supplier, key) => send(supplier, reason, key))}
      explain={(error) => explainStopped<Supplier>(t, error, (supplier) => supplier.name, errors.message)}
      done={() => null}
      toast={said}
      tellsReplay
      undo={action === "pause" ? resume : undefined}
      onClose={onClose}
    />
  );
}

// What a pause of the accounts would move: the lines taking traffic now (unknown while one's detail is read), and their
// share of every call of the last day, risky at half or more counted in whole calls (halfOrMore).
function pauseOf(
  t: TFunction<"admin">,
  targets: readonly Supplier[],
  linesOf: Props["linesOf"],
  traffic: Traffics | undefined,
) {
  const lines = targets.map((supplier) => linesOf?.(supplier));
  const taking = lines.some((n) => n === undefined) ? undefined : lines.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const diff = [
    {
      label: t("upstream.bulk.pause.lines"),
      before: taking === undefined ? "—" : t("upstream.bulk.pause.count", { count: taking }),
      after: t("upstream.bulk.pause.count", { count: 0 }),
    },
  ];
  if (!traffic || traffic.total === 0) return { diff, warn: t("upstream.bulk.pause.moves"), risky: false };
  const calls = targets.reduce((sum, supplier) => sum + traffic.ofSupplier(supplier.id).calls, 0);
  const risky = halfOrMore(calls, traffic.total);
  const share = t("upstream.bulk.pause.share", { share: Math.round((calls / traffic.total) * 100) });
  return { diff, warn: risky ? `${share}${t("upstream.bulk.pause.half")}` : share, risky };
}

// An account the run found no longer taking traffic is left alone (pauseOne): it is not one of those paused.
const skippedPause = (plan: Plan<Supplier, unknown>, supplier: Supplier) =>
  (plan.answers.get(supplier.id) as Paused | undefined)?.changed === false;

// What the run came to, in a sentence each: what was done (a replayed answer says so, but a test still tells each
// account's keys from the answer it replays), the accounts left alone, and the accounts the server turned down with why.
function told(
  t: TFunction<"admin">,
  errors: ReturnType<typeof useErrors>,
  action: BulkAction,
  targets: readonly Supplier[],
  plan: Plan<Supplier, unknown>,
  replayed: boolean,
) {
  const names = (of: readonly string[]) => of.join("、");
  const answered = targets.filter((supplier) => plan.answers.has(supplier.id));
  const done = answered.filter((supplier) => !skippedPause(plan, supplier));
  const skipped = answered.filter((supplier) => skippedPause(plan, supplier)).map((supplier) => supplier.name);
  const refused = targets
    .filter((supplier) => plan.refused.has(supplier.id))
    .map((supplier) =>
      t("upstream.bulk.why", { name: supplier.name, why: errors.message(plan.refused.get(supplier.id)) }),
    );
  const words = replayed && action !== "test" ? t("change.replayedToast") : doneWords(t, action, done, plan);
  return [
    done.length > 0 || (skipped.length === 0 && refused.length === 0) ? words : undefined,
    skipped.length > 0 ? t("upstream.bulk.pause.skipped", { names: names(skipped) }) : undefined,
    refused.length > 0 ? t("upstream.bulk.refused", { names: names(refused) }) : undefined,
  ]
    .filter((sentence) => sentence !== undefined)
    .join(t("upstream.bulk.sep.sentence"));
}

// What was done, in words: for a test what each account's keys came to, for the rest how many accounts.
function doneWords(
  t: TFunction<"admin">,
  action: BulkAction,
  done: readonly Supplier[],
  plan: Plan<Supplier, unknown>,
) {
  if (action !== "test") return t(`upstream.bulk.${action}.done`, { count: done.length });
  return done
    .map((supplier) => tested(t, supplier, plan.answers.get(supplier.id) as Checks))
    .join(t("upstream.bulk.sep.account"));
}

// What the test of one account's credentials found, in its words: each kind of result it had, or that it had no key to
// test (tallyChecks).
function tested(t: TFunction<"admin">, supplier: Supplier, checks: Checks | undefined) {
  const tally = tallyChecks(checks?.data ?? []);
  const parts = (["passed", "quota", "failed", "other"] as const)
    .filter((kind) => tally[kind] > 0)
    .map((kind) => t(`upstream.bulk.test.${kind}`, { count: tally[kind] }));
  return t("upstream.bulk.test.account", {
    name: supplier.name,
    result: parts.length > 0 ? parts.join(t("upstream.bulk.sep.part")) : t("upstream.bulk.test.noKeys"),
  });
}

// The inverse of a pause: every account it paused taken back in, each under a key of its own, and none it found paused
// already. One the server turns down fails the undo, which then says it may not all be undone. Limit, accepted: another
// admin who pauses an account between this run's read and its write is not told apart (the API does not say who changed
// it), so the undo then puts that account back too.
async function resume(paused: Plan<Supplier, unknown>, { reason }: { reason: string }) {
  const back = planOf(
    paused.steps.map((step) => step.item).filter((supplier) => (paused.answers.get(supplier.id) as Paused)?.changed),
  );
  const out = await runPlan(back, idOf, (supplier, key) => statusOf(supplier, "active", reason, key));
  if (out.data.refused.size > 0) throw new Error("not every account was resumed");
}
