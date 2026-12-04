import { ApiError } from "@axiom/api";
import { refused } from "@axiom/app";

// A change made to several upstream accounts at once (the design's 多选: 同步, 测试, 暂停接流量) is one request per
// account, as the API has no batch for them. The invariants:
// - each account's request has its own Idempotency-Key, fixed when the plan is made (ChangeDialog's read), so a plan
//   sent again after a lost answer sends the same requests and nothing is done twice;
// - an account the server refuses on its own (409: it is no longer in a state for this; 404: it was removed; 429: too
//   many tests) is counted as not done and the rest go on, as one account moving under the page must not stop the
//   others; a refusal of the session (401, 403) or an answer that is not a refusal stops the plan, which ChangeDialog
//   then settles as it does any change.
export type Plan<T, A> = { steps: { item: T; key: string }[]; answers: Map<string, A>; refused: Map<string, unknown> };

export const planOf = <T, A = unknown>(items: readonly T[]): Plan<T, A> => ({
  steps: items.map((item) => ({ item, key: crypto.randomUUID() })),
  answers: new Map(),
  refused: new Map(),
});

const ownRefusal = (error: unknown) =>
  refused(error) && error instanceof ApiError && error.status !== 401 && error.status !== 403;

// runPlan sends the steps not yet answered, one after another, and keeps each answer, and each refusal with its error,
// by the item's ID.
export async function runPlan<T, A>(
  plan: Plan<T, A>,
  idOf: (item: T) => string,
  send: (item: T, key: string) => Promise<{ data: A; replayed: boolean }>,
) {
  let replayed = true;
  for (const { item, key } of plan.steps) {
    const id = idOf(item);
    if (plan.answers.has(id)) continue;
    try {
      const sent = await send(item, key);
      replayed &&= sent.replayed;
      plan.refused.delete(id);
      plan.answers.set(id, sent.data);
    } catch (error) {
      if (!ownRefusal(error)) throw error;
      plan.refused.set(id, error);
    }
  }
  return { data: plan, replayed: replayed && plan.answers.size > 0 };
}
