import { ApiError } from "@axiom/api";
import { refused } from "@axiom/app";

// A change made to several things at once (upstream accounts, users, approvals) is one request per item, as the API has no
// batch for them. The invariants, kept here once for every page that does it:
// - each item's request has its own Idempotency-Key, fixed before anything is sent (stepsOf), so the same plan sent
//   again after a lost answer sends the same requests and nothing is done twice;
// - an item the server refuses on its own (a 4xx with a code: it is no longer in a state for this, it was removed, a
//   limit) is kept with its error and the rest go on, as one item moving under the page must not stop the others;
// - a refusal of the session (401, 403) or an answer that is not a refusal (no answer, a server failure) stops the run
//   and is thrown, which ChangeDialog then settles as it does any change; what was done stays done on the server.
export type Step<T> = { item: T; key: string };

// What a run has answered so far, by the item's ID, and what the server refused with its error.
export type Run<A> = { answers: Map<string, A>; refused: Map<string, ApiError> };

export const newRun = <A>(): Run<A> => ({ answers: new Map(), refused: new Map() });

export const stepsOf = <T>(items: readonly T[], keyAt: (index: number) => string): Step<T>[] =>
  items.map((item, index) => ({ item, key: keyAt(index) }));

// The key of the item at an index made from the dialog's: its last twelve digits are the index, so one dialog's keys
// differ from each other and are the same each time the same change is sent again.
export const derivedKey = (key: string, index: number) => `${key.slice(0, 24)}${index.toString(16).padStart(12, "0")}`;

const ownRefusal = (error: unknown): error is ApiError =>
  refused(error) && error instanceof ApiError && error.status !== 401 && error.status !== 403;

// runSteps sends the steps the run has not answered, one after another, and keeps each answer, and each refusal with its
// error, in the run. replayed is true when every request done was the stored answer of an earlier try.
export async function runSteps<T, A, R extends Run<A>>(
  steps: readonly Step<T>[],
  idOf: (item: T) => string,
  send: (item: T, key: string) => Promise<{ data: A; replayed: boolean }>,
  run: R,
) {
  let replayed = true;
  for (const { item, key } of steps) {
    const id = idOf(item);
    if (run.answers.has(id)) continue;
    try {
      const sent = await send(item, key);
      replayed &&= sent.replayed;
      run.refused.delete(id);
      run.answers.set(id, sent.data);
    } catch (error) {
      if (!ownRefusal(error)) throw error;
      run.refused.set(id, error);
    }
  }
  return { data: run, replayed: replayed && run.answers.size > 0 };
}

// runKeyed is a run for a dialog that makes its plan when it is sent: the keys come from the dialog's, so the whole is sent
// again with the same keys after a lost answer and the writes made are replayed, not repeated. Items come back in the
// order given, split into those done with their answer and those refused with their error.
export async function runKeyed<T, A>(
  items: readonly T[],
  dialogKey: string,
  idOf: (item: T) => string,
  write: (item: T, key: string) => Promise<A>,
) {
  const { data } = await runSteps(
    stepsOf(items, (index) => derivedKey(dialogKey, index)),
    idOf,
    (item, key) => write(item, key).then((answer) => ({ data: answer, replayed: false })),
    newRun<A>(),
  );
  return {
    done: items
      .filter((item) => data.answers.has(idOf(item)))
      .map((item) => ({ item, answer: data.answers.get(idOf(item)) as A })),
    failed: items
      .filter((item) => data.refused.has(idOf(item)))
      .map((item) => ({ item, error: data.refused.get(idOf(item)) as ApiError })),
  };
}
