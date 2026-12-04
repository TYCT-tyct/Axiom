import type { AdminSchemas, ApiError } from "@axiom/api";
import { refused } from "@axiom/app";

type Approval = AdminSchemas["OperationsApproval"];

// The key of the write for the approval at an index: the dialog's key with its last twelve digits made the index, so one
// dialog's keys differ from each other and are the same each time the same batch is sent again.
const itemKey = (key: string, index: number) => `${key.slice(0, 24)}${index.toString(16).padStart(12, "0")}`;

// approveEach approves the approvals one at a time, each with a key of its own, so the server's refusal of one (it
// lapsed, or was decided elsewhere) leaves the others done and is kept with its approval. An answer that is not a
// refusal leaves it unknown whether that write was made, so it stops there and the whole is sent again with the same
// keys: the writes made are replayed, not repeated.
export async function approveEach(
  targets: readonly Approval[],
  key: string,
  write: (approval: Approval, key: string) => Promise<Approval>,
) {
  const done: Approval[] = [];
  const failed: { approval: Approval; error: ApiError }[] = [];
  for (const [index, approval] of targets.entries()) {
    try {
      done.push(await write(approval, itemKey(key, index)));
    } catch (error) {
      if (!refused(error)) throw error;
      failed.push({ approval, error: error as ApiError });
    }
  }
  return { done, failed };
}
