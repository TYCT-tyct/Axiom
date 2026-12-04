import { ApiError } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { derivedKey, newRun, runKeyed, runSteps, stepsOf } from "./bulk-run";

const refusal = (status: number) =>
  new ApiError(status, null, { body: { error: { code: status === 409 ? "conflict" : "forbidden", message: "no" } } });

const dialogKey = "11111111-2222-4333-8444-555555555555";
const id = (item: string) => item;

describe("a change to several items", () => {
  it.each([
    { case: "every one done", answers: ["ok", "ok", "ok"], done: ["a", "b", "c"], refused: [] },
    { case: "one moved under the page", answers: ["ok", 409, "ok"], done: ["a", "c"], refused: ["b"] },
    { case: "one removed, one over a limit", answers: [404, 429, "ok"], done: ["c"], refused: ["a", "b"] },
  ])("goes on past an item's own refusal: $case", async ({ answers, done, refused }) => {
    const items = ["a", "b", "c"];
    const { data } = await runSteps(
      stepsOf(items, (at) => `k${at}`),
      id,
      async (item) => {
        const answer = answers[items.indexOf(item)];
        if (typeof answer === "number") throw refusal(answer);
        return { data: item, replayed: false };
      },
      newRun<string>(),
    );
    expect([...data.answers.keys()]).toEqual(done);
    expect([...data.refused.keys()]).toEqual(refused);
  });

  it.each([
    ["a lost session", refusal(401)],
    ["a missing permission", refusal(403)],
    ["no answer", new ApiError(0, null)],
    ["a server failure", new ApiError(500, null, { body: { error: { code: "internal", message: "x" } } })],
  ])("stops at %s, and sent again sends only the rest under the same keys", async (_, error) => {
    const steps = stepsOf(["a", "b"], (at) => `key-${at}`);
    const run = newRun<string>();
    const sent: string[] = [];
    let fail = true;
    const send = async (item: string, key: string) => {
      sent.push(`${item}:${key}`);
      if (item === "b" && fail) throw error;
      return { data: item, replayed: false };
    };
    await expect(runSteps(steps, id, send, run)).rejects.toBe(error);
    expect([...run.answers.keys()]).toEqual(["a"]);
    expect(run.refused.size).toBe(0);
    fail = false;
    await runSteps(steps, id, send, run);
    expect(sent).toEqual(["a:key-0", "b:key-1", "b:key-1"]);
  });

  it("is a replay only when every request done was one, and never when none was done", async () => {
    const replays = [true, false];
    const run = (items: number[], replayed: (n: number) => boolean) =>
      runSteps(stepsOf(items, String), String, async (n) => ({ data: n, replayed: replayed(n) }), newRun<number>());
    expect((await run([0, 1], (n) => replays[n] ?? false)).replayed).toBe(false);
    expect((await run([0], () => true)).replayed).toBe(true);
    expect((await run([], () => true)).replayed).toBe(false);
  });
});

describe("a change whose keys come from the dialog's", () => {
  it("gives each item a key of its own in the shape of a key, the same each time it is sent again", async () => {
    const sent: string[] = [];
    await runKeyed(["a", "b", "c"], dialogKey, id, async (_, key) => void sent.push(key));
    expect(new Set(sent).size).toBe(3);
    expect(sent.every((key) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key) && key !== dialogKey)).toBe(
      true,
    );
    expect(sent[0]).toBe(derivedKey(dialogKey, 0));
    const again: string[] = [];
    await runKeyed(["a", "b", "c"], dialogKey, id, async (_, key) => void again.push(key));
    expect(again).toEqual(sent);
  });

  it("returns the items in the order given, split into those done with their answer and those refused", async () => {
    const out = await runKeyed(["a", "b", "c"], dialogKey, id, async (item) => {
      if (item === "b") throw refusal(409);
      return item.toUpperCase();
    });
    expect(out.done).toEqual([
      { item: "a", answer: "A" },
      { item: "c", answer: "C" },
    ]);
    expect(out.failed.map(({ item, error }) => [item, error.code])).toEqual([["b", "conflict"]]);
  });
});
