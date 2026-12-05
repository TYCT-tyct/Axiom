import { ApiError } from "@axiom/api";
import { refused } from "@axiom/app";
import type { TFunction } from "i18next";

// A change made to several things at once (upstream accounts, users, approvals) is one request per item, as the API has no
// batch for them. The invariants, kept here once for every page that does it:
// - the plan is made once, when its dialog opens (a page keeps it in the dialog's state and gives it as the dialog's read):
//   each item has its own Idempotency-Key fixed in it, so the plan sent again, after a lost answer or a refusal that
//   stopped it, sends the same requests under the same keys, and only for the items not yet answered;
// - an item the server refuses on its own (a 4xx with a code: it is no longer in a state for this, it was removed, a
//   limit) is kept with its error and the rest go on, as one item moving under the page must not stop the others;
// - a refusal of the session (401, 403), a rate limit (429: whether the item was done is then not known) or an answer
//   that is not a refusal (no answer, a server failure) stops the run with a StoppedRun: the error ChangeDialog
//   classifies as it would the cause, which also says what was done, where it stopped and what was not sent. What was
//   done stays done on the server.
type Step<T> = { item: T; key: string };

// What a run has answered so far, by the item's ID, and what the server refused with its error.
type Run<A> = { answers: Map<string, A>; refused: Map<string, ApiError> };
export type Plan<T, A> = Run<A> & { steps: Step<T>[] };

export const planOf = <T, A = unknown>(items: readonly T[]): Plan<T, A> => ({
  steps: items.map((item) => ({ item, key: crypto.randomUUID() })),
  answers: new Map(),
  refused: new Map(),
});

// StoppedRun is the cause of a stop with the progress at that moment: it is an ApiError of the same status and code, so
// whatever treats the cause treats this the same way.
export class StoppedRun<T> extends ApiError {
  constructor(
    cause: ApiError,
    readonly done: T[],
    readonly stoppedAt: T,
    readonly unsent: T[],
    readonly refused: { item: T; error: ApiError }[],
  ) {
    super(cause.status, cause.requestId, {
      cause,
      body: { error: { code: cause.code, message: cause.message, fields: cause.fields } },
    });
  }
}

// A 429 is not the item's refusal: the rate limit answers before the stored answer of the item's key is looked up, so a
// send again after a lost answer meets it for an item the server may already have done. It stops the run as no answer.
const ownRefusal = (error: unknown): error is ApiError =>
  refused(error) && error instanceof ApiError && error.status !== 401 && error.status !== 403 && error.status !== 429;

// runPlan sends the steps the plan has not answered, one after another, and keeps each answer, and each refusal with its
// error, in the plan. replayed is true when every request done was the stored answer of an earlier try.
export async function runPlan<T, A>(
  plan: Plan<T, A>,
  idOf: (item: T) => string,
  send: (item: T, key: string) => Promise<{ data: A; replayed: boolean }>,
) {
  let replayed = true;
  for (const [at, { item, key }] of plan.steps.entries()) {
    const id = idOf(item);
    // An item answered, or refused by the server, is final for this plan: a person reopens the dialog to try it again.
    if (plan.answers.has(id) || plan.refused.has(id)) continue;
    try {
      const sent = await send(item, key);
      replayed &&= sent.replayed;
      plan.answers.set(id, sent.data);
    } catch (error) {
      if (ownRefusal(error)) {
        plan.refused.set(id, error);
      } else if (error instanceof ApiError) {
        const rest = plan.steps.slice(at + 1).map((step) => step.item);
        throw new StoppedRun(
          error,
          plan.steps.map((step) => step.item).filter((one) => plan.answers.has(idOf(one))),
          item,
          rest.filter((one) => !plan.answers.has(idOf(one)) && !plan.refused.has(idOf(one))),
          outcomeOf(plan, idOf).failed,
        );
      } else {
        throw error;
      }
    }
  }
  return { data: plan, replayed: replayed && plan.answers.size > 0 };
}

// outcomeOf is what a plan has come to, in the order of its items: those done with their answer, those refused with the
// server's error.
export function outcomeOf<T, A>(plan: Plan<T, A>, idOf: (item: T) => string) {
  const items = plan.steps.map((step) => step.item);
  return {
    done: items
      .filter((item) => plan.answers.has(idOf(item)))
      .map((item) => ({ item, answer: plan.answers.get(idOf(item)) as A })),
    failed: items
      .filter((item) => plan.refused.has(idOf(item)))
      .map((item) => ({ item, error: plan.refused.get(idOf(item)) as ApiError })),
  };
}

// explainStopped is what a dialog says of a run that stopped: what was done, what the server refused (reasonOf words each
// refusal as the dialog's result lines do), where it stopped and why, what was not sent, and that sending again does only
// the rest. Nothing for an error that is not a stop, which keeps the dialog's own words.
export function explainStopped<T>(
  t: TFunction,
  error: unknown,
  nameOf: (item: T) => string,
  reasonOf: (error: ApiError) => string,
) {
  if (!(error instanceof StoppedRun)) return undefined;
  const stopped = error as StoppedRun<T>;
  const names = (items: T[]) => items.map(nameOf).join(t("change.bulkStopped.join"));
  const auth = error.status === 401 || error.status === 403;
  return [
    stopped.done.length > 0 ? t("change.bulkStopped.done", { names: names(stopped.done) }) : undefined,
    stopped.refused.length > 0
      ? t("change.bulkStopped.refused", {
          items: stopped.refused
            .map((one) => t("change.bulkStopped.refusedItem", { name: nameOf(one.item), why: reasonOf(one.error) }))
            .join(t("change.bulkStopped.join")),
        })
      : undefined,
    t(auth ? "change.bulkStopped.auth" : "change.bulkStopped.unknown", { name: nameOf(stopped.stoppedAt) }),
    stopped.unsent.length > 0 ? t("change.bulkStopped.unsent", { names: names(stopped.unsent) }) : undefined,
  ]
    .filter((line) => line !== undefined)
    .join(t("change.bulkStopped.sep"));
}
