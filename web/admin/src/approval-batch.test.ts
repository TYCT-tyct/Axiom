import { type AdminSchemas, ApiError } from "@axiom/api";
import { expect, it, vi } from "vitest";
import { approveEach } from "./approval-batch";

type Approval = AdminSchemas["OperationsApproval"];

const one = (id: string) => ({ id }) as Approval;
const key = "11111111-2222-3333-4444-555555555555";

const conflict = () => new ApiError(409, "r", { body: { error: { code: "conflict", message: "decided" } } });

it("writes once per approval, each with a key of its own that a second send repeats", async () => {
  const write = vi.fn((approval: Approval, _key: string) => Promise.resolve(approval));
  const targets = [one("a"), one("b"), one("c")];
  await approveEach(targets, key, write);
  const first = write.mock.calls.map(([, k]) => k);
  expect(new Set(first).size).toBe(3);
  expect(first[0]).toBe("11111111-2222-3333-4444-000000000000");
  await approveEach(targets, key, write);
  expect(write.mock.calls.slice(3).map(([, k]) => k)).toEqual(first);
});

it("keeps a refusal with the approval it was for and goes on with the rest", async () => {
  const write = vi.fn((approval: Approval, _key: string) =>
    approval.id === "b" ? Promise.reject(conflict()) : Promise.resolve(approval),
  );
  const outcome = await approveEach([one("a"), one("b"), one("c")], key, write);
  expect(outcome.done.map((a) => a.id)).toEqual(["a", "c"]);
  expect(outcome.failed.map(({ approval }) => approval.id)).toEqual(["b"]);
});

it("stops at an answer that does not say whether the write was made", async () => {
  const write = vi.fn((approval: Approval, _key: string) =>
    approval.id === "b" ? Promise.reject(new TypeError("network")) : Promise.resolve(approval),
  );
  await expect(approveEach([one("a"), one("b"), one("c")], key, write)).rejects.toThrow("network");
  expect(write).toHaveBeenCalledTimes(2);
});
