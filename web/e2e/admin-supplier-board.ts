import assert from "node:assert/strict";
import { knownNames } from "./admin-base-prices.ts";
import type { AdminState, Schemas } from "./admin-data.ts";
import { uuid } from "./admin-fixtures.ts";
import { supplyNotices, syncHistory } from "./admin-supply.ts";
import { at } from "./design-admin-data.ts";

type Detail = Schemas["SupplierDetail"];
type Notice = Schemas["SupplierInboxItem"];
type Supplier = {
  id: string;
  um?: { up: string; to: string; st: string; grs: string[] }[];
};

// Harbor's two known names do not yet appear in the board's catalog. The API identifies each by catalog ID
// even before it goes on sale, with a separate discovery row for each group that reported the name.
function harborModels(detail: Detail, supplier: Supplier) {
  const authors: Record<string, string> = { "claude-haiku-5": "anthropic", "gpt-6.1-codex": "openai" };
  const names = (supplier.um ?? []).filter((name) => name.st === "unlisted");
  knownNames.set(
    detail,
    names.flatMap((name, i) =>
      detail.groups
        .filter((group) => name.grs.includes(group.name))
        .map((group) => ({
          group_id: group.id,
          upstream_name: name.up,
          formats: [],
          pile: "known",
          first_seen_at: at("今天 12:40"),
          model_id: uuid(5, 1000 + i),
          model_slug: `${authors[name.to]}/${name.to}` as Schemas["ModelSlug"],
          model_status: "draft",
        })),
    ),
  );
}

// AD.inbox and adInbox combine four standing notices with a low balance and a rejected key. The remaining
// three board rows review model-list changes, for which SupplierInboxKind has no equivalent.
export function boardSupplierActivity(state: AdminState, suppliers: Supplier[]) {
  const detail = (id: string) => state.suppliers[suppliers.findIndex((supplier) => supplier.id === id)] as Detail;
  const harbor = detail("harbor");
  const source = suppliers.find((supplier) => supplier.id === "harbor");
  const ratio = harbor.groups.find((group) => group.name === "claude-max");
  const added = detail("north").groups.find((group) => group.name === "gemini-pro");
  assert(source && ratio && added, "Harbor and the two board notice groups must exist");
  const account = harbor.supplier;
  const notices: Notice[] = [];
  const notice = (supplier: Detail, time: string, fields: Pick<Notice, "kind"> & Partial<Notice>) => {
    const seen = at(time);
    notices.push({
      id: uuid(12, notices.length + 1),
      supplier_id: supplier.supplier.id,
      first_seen_at: seen,
      last_seen_at: seen,
      ...fields,
    });
  };
  notice(harbor, "09:00", {
    kind: "low_balance",
    balance_native: account.balance_native,
    balance_days: account.balance_days,
  });
  notice(harbor, "12:40", {
    kind: "ratio_changed",
    group_id: ratio.id,
    previous_ratio: ratio.previous_ratio,
    ratio: ratio.ratio,
  });
  notice(detail("pacific"), "08:00", {
    kind: "cost_mismatch",
    date: "2026-11-22",
    estimated_native: "61.20",
    charged_native: "66.22",
  });
  notice(detail("north"), "13:00", { kind: "group_added", group_id: added.id, ratio: added.ratio });
  notice(detail("oai"), "13:30", {
    kind: "unlisted_model_called",
    upstream_name: "gpt-6.1-mini",
    calls: 86,
    accounts: 3,
  });
  for (const supplier of state.suppliers) {
    for (const key of supplier.credentials.filter((key) => key.status === "rejected")) {
      notice(supplier, "13:40", { kind: "key_invalid", credential_id: key.id, group_id: key.group_id });
    }
  }
  state.pending = [];
  supplyNotices.set(state, notices);
  harborHistory(harbor, ratio);
  harborModels(harbor, source);
}

function harborHistory(harbor: Detail, ratio: Schemas["SupplierGroup"]) {
  syncHistory.set(harbor, [
    {
      version: 2,
      at: at("12:40"),
      events: [
        { kind: "ratio_changed", subject: ratio.name, group_id: ratio.id, old: ratio.previous_ratio, new: ratio.ratio },
      ],
    },
    {
      version: 1,
      at: at("09:00"),
      events: [{ kind: "balance_low", subject: "", new: harbor.supplier.balance_native }],
    },
  ]);
  harbor.sync_tasks = [
    { task: "catalog", last_ok_at: at("12:40"), failures: 0, halted: false },
    { task: "balance", last_ok_at: at("09:00"), failures: 0, halted: false },
  ];
}
