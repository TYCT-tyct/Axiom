import { expect, it } from "vitest";
import { pluginCallMatches } from "./plugins";

const call = (model: string, account: string, oks: boolean[]) => ({
  model,
  account_id: account,
  plugins: oks.map((ok) => ({ plugin: "web" as const, ok })),
});

// The list of requests that used a plugin is narrowed in the page, over what is loaded: by the account or the model
// typed, and to those a plugin run failed in.
it.each([
  { case: "no narrowing", text: "", failed: false, want: [true, true, true] },
  { case: "a model, any case", text: "GPT", failed: false, want: [true, false, true] },
  { case: "an account", text: "acc-b", failed: false, want: [false, true, false] },
  { case: "failed runs", text: "", failed: true, want: [false, true, true] },
  { case: "failed runs of a model", text: " gpt ", failed: true, want: [false, false, true] },
])("keeps what $case leaves", ({ text, failed, want }) => {
  const calls = [
    call("gpt-5", "acc-a", [true]),
    call("claude", "acc-b", [true, false]),
    call("gpt-4", "acc-c", [false]),
  ];
  expect(calls.map((one) => pluginCallMatches(one, text, failed))).toEqual(want);
});
