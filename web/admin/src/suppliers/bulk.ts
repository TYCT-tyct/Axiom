import { newRun, type Run, runSteps, type Step, stepsOf } from "../bulk-run";

// A change made to several upstream accounts at once (the design's 多选: 同步, 测试, 暂停接流量) is a plan: its keys are
// made when the plan is (ChangeDialog's read), and the run keeps its answers and refusals in it (bulk-run.ts).
export type Plan<T, A> = Run<A> & { steps: Step<T>[] };

export const planOf = <T, A = unknown>(items: readonly T[]): Plan<T, A> => ({
  steps: stepsOf(items, () => crypto.randomUUID()),
  ...newRun<A>(),
});

export const runPlan = <T, A>(
  plan: Plan<T, A>,
  idOf: (item: T) => string,
  send: (item: T, key: string) => Promise<{ data: A; replayed: boolean }>,
) => runSteps(plan.steps, idOf, send, plan);
