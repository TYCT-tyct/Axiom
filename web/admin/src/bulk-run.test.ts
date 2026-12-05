import { ApiError } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { explainStopped, outcomeOf, planOf, runPlan, StoppedRun } from "./bulk-run";

const refusal = (status: number) =>
  new ApiError(status, null, { body: { error: { code: status === 409 ? "conflict" : "forbidden", message: "no" } } });

const id = (item: string) => item;
const ok = async (item: string) => ({ data: item, replayed: false });

describe("a change to several items", () => {
  it.each([
    { case: "every one done", answers: ["ok", "ok", "ok"], done: ["a", "b", "c"], refused: [] },
    { case: "one moved under the page", answers: ["ok", 409, "ok"], done: ["a", "c"], refused: ["b"] },
    { case: "one removed, one over its own limit", answers: [404, 422, "ok"], done: ["c"], refused: ["a", "b"] },
  ])("goes on past an item's own refusal: $case", async ({ answers, done, refused }) => {
    const items = ["a", "b", "c"];
    const plan = planOf<string, string>(items);
    await runPlan(plan, id, async (item) => {
      const answer = answers[items.indexOf(item)];
      if (typeof answer === "number") throw refusal(answer);
      return { data: item, replayed: false };
    });
    expect([...plan.answers.keys()]).toEqual(done);
    expect([...plan.refused.keys()]).toEqual(refused);
  });

  it("gives each item a key of its own, made with the plan", () => {
    const plan = planOf(["a", "b", "c"]);
    expect(new Set(plan.steps.map((step) => step.key)).size).toBe(3);
    expect(plan.steps.every((step) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(step.key))).toBe(true);
  });

  it("is a replay only when every request done was one, and never when none was done", async () => {
    const run = (items: number[], replayed: (n: number) => boolean) =>
      runPlan(planOf<number, number>(items), String, async (n) => ({ data: n, replayed: replayed(n) }));
    expect((await run([0, 1], (n) => n === 0)).replayed).toBe(false);
    expect((await run([0], () => true)).replayed).toBe(true);
    expect((await run([], () => true)).replayed).toBe(false);
  });

  it("says what each item came to, in the order of the plan", async () => {
    const plan = planOf<string, string>(["a", "b", "c"]);
    await runPlan(plan, id, async (item) => {
      if (item === "b") throw refusal(409);
      return { data: item.toUpperCase(), replayed: false };
    });
    const out = outcomeOf(plan, id);
    expect(out.done).toEqual([
      { item: "a", answer: "A" },
      { item: "c", answer: "C" },
    ]);
    expect(out.failed.map(({ item, error }) => [item, error.code])).toEqual([["b", "conflict"]]);
  });
});

describe("a run that stops", () => {
  // A is done, B is refused by the session, C is never sent: what the result shows, and what a send again does.
  it.each([
    ["a lost session", refusal(401)],
    ["a missing permission", refusal(403)],
    ["a rate limit met before the stored answer is looked up", refusal(429)],
    ["no answer", new ApiError(0, null)],
    ["a server failure", new ApiError(500, null, { body: { error: { code: "internal", message: "x" } } })],
  ])(
    "at %s throws what was done, where it stopped and what was not sent, and a send again does only the rest under the same keys",
    async (_, error) => {
      const plan = planOf<string, string>(["a", "b", "c"]);
      const keys = plan.steps.map((step) => step.key);
      const sent: string[] = [];
      let fail = true;
      const send = async (item: string, key: string) => {
        sent.push(`${item}:${key}`);
        if (item === "b" && fail) throw error;
        return { data: item, replayed: false };
      };
      const stopped = await runPlan(plan, id, send).catch((caught: unknown) => caught);
      expect(stopped).toBeInstanceOf(StoppedRun);
      expect(stopped).toMatchObject({ status: error.status, done: ["a"], stoppedAt: "b", unsent: ["c"] });
      expect((stopped as StoppedRun<string>).code).toBe(error.code);
      expect(plan.refused.size).toBe(0);
      fail = false;
      await runPlan(plan, id, send);
      expect(sent).toEqual([`a:${keys[0]}`, `b:${keys[1]}`, `b:${keys[1]}`, `c:${keys[2]}`]);
      expect([...plan.answers.keys()]).toEqual(["a", "b", "c"]);
    },
  );

  // A is refused by the server, B by the session, C is never sent: the stop says all three, and a send again leaves A alone.
  it("keeps an item's own refusal through a stop, says it, and does not send it again", async () => {
    const plan = planOf<string, string>(["a", "b", "c"]);
    const sent: string[] = [];
    let denied = true;
    const send = async (item: string, key: string) => {
      sent.push(`${item}:${key}`);
      if (item === "a") throw refusal(409);
      if (item === "b" && denied) throw refusal(403);
      return { data: item, replayed: false };
    };
    const stopped = (await runPlan(plan, id, send).catch((caught: unknown) => caught)) as StoppedRun<string>;
    expect(stopped.refused.map(({ item, error }) => [item, error.code])).toEqual([["a", "conflict"]]);
    expect(stopped).toMatchObject({ done: [], stoppedAt: "b", unsent: ["c"] });
    const t = ((key: string, values?: Record<string, string>) =>
      `${key}${values ? JSON.stringify(values) : ""}`) as unknown as Parameters<typeof explainStopped>[0];
    const said = explainStopped<string>(t, stopped, id, () => "why");
    expect(said).toContain(JSON.stringify('change.bulkStopped.refusedItem{"name":"a","why":"why"}').slice(1, -1));
    denied = false;
    const keys = plan.steps.map((step) => step.key);
    await runPlan(plan, id, send);
    expect(sent).toEqual([`a:${keys[0]}`, `b:${keys[1]}`, `b:${keys[1]}`, `c:${keys[2]}`]);
    expect([...plan.refused.keys()]).toEqual(["a"]);
  });

  // The server may have done A on the first try and lost its answer; the send again meets the rate limit, which is
  // answered before the stored answer is looked up, so A is neither done nor refused as far as the page can know.
  it("keeps an item unknown, not refused, when the send again meets a rate limit, and takes its stored answer later", async () => {
    const plan = planOf<string, string>(["a"]);
    const replies = [new ApiError(0, null), refusal(429), "stored"];
    const send = async () => {
      const reply = replies.shift();
      if (reply instanceof ApiError) throw reply;
      return { data: String(reply), replayed: true };
    };
    await expect(runPlan(plan, id, send)).rejects.toBeInstanceOf(StoppedRun);
    await expect(runPlan(plan, id, send)).rejects.toMatchObject({ status: 429, stoppedAt: "a", refused: [] });
    expect(plan.refused.size).toBe(0);
    const out = await runPlan(plan, id, send);
    expect(out).toMatchObject({ replayed: true });
    expect(outcomeOf(plan, id).done).toEqual([{ item: "a", answer: "stored" }]);
  });

  it("does not wrap an error that is not an answer of the server", async () => {
    const lost = new TypeError("network");
    await expect(
      runPlan(planOf(["a"]), id, async () => {
        throw lost;
      }),
    ).rejects.toBe(lost);
  });

  it("is told in words: what was done, who was refused or got no answer, and what was not sent", async () => {
    const t = ((key: string, values?: Record<string, string>) =>
      `${key}${values ? JSON.stringify(values) : ""}`) as unknown as Parameters<typeof explainStopped>[0];
    const stop = (error: ApiError) =>
      runPlan(planOf(["a", "b", "c"]), id, (item) => (item === "b" ? Promise.reject(error) : ok(item))).catch(
        (caught: unknown) => caught,
      );
    const auth = explainStopped<string>(
      t,
      await stop(refusal(403)),
      (item) => item.toUpperCase(),
      () => "why",
    );
    expect(auth).toContain('change.bulkStopped.done{"names":"A"}');
    expect(auth).toContain('change.bulkStopped.auth{"name":"B"}');
    expect(auth).toContain('change.bulkStopped.unsent{"names":"C"}');
    expect(explainStopped<string>(t, await stop(new ApiError(0, null)), id, () => "why")).toContain(
      "change.bulkStopped.unknown",
    );
    expect(explainStopped(t, new Error("x"), id, () => "why")).toBeUndefined();
  });
});
