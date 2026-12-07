import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, TableToolbar } from "@axiom/boards/ds";
import { ActionButton, Cluster, DataState, EmptyState } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { notBuilt } from "../monitor-queries";
import type { SupplierView } from "../queries";
import { TestAllDialog } from "./credential-dialogs";
import { CredentialDrawer } from "./credential-drawer";
import { CredentialTable, matching, useSuppliers } from "./credentials";
import { BindKeyDialog } from "./dialogs";
import { UnboundKeys } from "./lists";
import { stepsOf } from "./parts";
import { credentialsListQuery } from "./queries";
import { AddKeysDialog, ReplaceCloudDialog } from "./supplier-dialogs";
import { modeOf } from "./upstream";

type Credential = AdminSchemas["SupplierCredential"];
type Open = "add" | "replace" | "test" | { bind: AdminSchemas["UpstreamKey"] };

// Key (adPg_supplier's keys tab): the channel's own credentials, with what each holds now where the node counts it,
// and for a relay the keys it lists that Axiom has not bound. A relay takes a pasted token for a group, a direct API
// more keys, a cloud platform a new credential.
export default function SupplierKeysTab({ detail, credential }: { detail: SupplierView; credential?: string }) {
  const { t } = useTranslation();
  const { supplier } = detail;
  const list = useInfiniteQuery(credentialsListQuery({ supplier_id: supplier.id }));
  const [typed, setTyped] = useState("");
  // Older nodes do not list credentials across suppliers. The detail read still has the keys without the live counts.
  const fallback = notBuilt(list.error);
  const rows = fallback ? detail.credentials : list.data?.pages.flatMap((page) => page.data);
  // The count is the list's only when every page is in.
  const whole = rows !== undefined && (fallback || !list.hasNextPage);
  const { suppliers, lineOf } = useSuppliers();
  const shown = rows && matching(rows, typed, new Map(suppliers).set(supplier.id, supplier), lineOf);
  return (
    <>
      <TableToolbar
        label={t("upstream.keys.search")}
        search={{ label: t("upstream.keys.search"), value: typed, onChange: setTyped }}
        count={whole && shown ? { shown: shown.length, total: rows.length } : undefined}
        unit={t("upstream.rows")}
      >
        <KeyActions detail={detail} />
      </TableToolbar>
      <AdminCard layout="table">
        {fallback ? (
          <KeyRows supplier={supplier} credential={credential} rows={detail.credentials} typed={typed} />
        ) : (
          <DataState query={list}>
            {(data) => (
              <KeyRows
                supplier={supplier}
                credential={credential}
                rows={data.pages.flatMap((page) => page.data)}
                typed={typed}
              />
            )}
          </DataState>
        )}
      </AdminCard>
      {modeOf(supplier) === "relay" ? <Unbound detail={detail} /> : null}
    </>
  );
}

function KeyRows({
  supplier,
  credential,
  rows: all,
  typed,
}: {
  supplier: AdminSchemas["Supplier"];
  credential?: string;
  rows: Credential[];
  typed: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { suppliers, lineOf, groupOf } = useSuppliers();
  const known = new Map(suppliers).set(supplier.id, supplier);
  const rows = matching(all, typed, known, lineOf);
  const show = (id: string | undefined, replace = false) =>
    void navigate({
      to: "/suppliers/$supplierId",
      params: { supplierId: supplier.id },
      search: { tab: "keys", credential: id },
      replace,
    });
  const index = rows.findIndex((row) => row.id === credential);
  const opened = rows[index];
  return (
    <>
      {rows.length === 0 ? (
        <EmptyState compact title={t(all.length === 0 ? "upstream.keys.empty.title" : "upstream.keys.noMatch.title")}>
          {t(all.length === 0 ? "upstream.keys.empty.body" : "upstream.keys.noMatch.body")}
        </EmptyState>
      ) : (
        <CredentialTable
          rows={rows}
          suppliers={known}
          lineOf={groupOf}
          across={false}
          accountLabel={t(modeOf(supplier) === "relay" ? "upstream.detail.tabs.tokens" : "upstream.detail.tabs.keys")}
          onOpen={(row) => show(row.id)}
          current={credential}
        />
      )}
      {opened ? (
        <CredentialDrawer
          credential={opened}
          supplier={supplier}
          line={lineOf(opened)}
          all={all}
          steps={stepsOf(t, index, rows, (id) => show(id, true))}
          onClose={() => show(undefined)}
        />
      ) : null}
    </>
  );
}

function KeyActions({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Open | null>(null);
  const { supplier } = detail;
  const mode = modeOf(supplier);
  if (!can(useSession(), "suppliers.manage") || supplier.status === "removed") return null;
  const close = () => setOpen(null);
  return (
    <Cluster>
      <ActionButton size="sm" icon="status" onClick={() => setOpen("test")}>
        {t("upstream.keys.testAll")}
      </ActionButton>
      <ActionButton size="sm" icon="plus" onClick={() => setOpen(mode === "cloud" ? "replace" : "add")}>
        {t(
          mode === "relay"
            ? "upstream.groups.paste"
            : mode === "cloud"
              ? "upstream.credential.replace"
              : "upstream.addKeys.open",
        )}
      </ActionButton>
      {open === "test" ? <TestAllDialog supplierId={supplier.id} onClose={close} /> : null}
      {open === "add" ? <AddKeysDialog supplier={supplier} groups={detail.groups} onClose={close} /> : null}
      {open === "replace" ? <ReplaceCloudDialog supplier={supplier} onClose={close} /> : null}
    </Cluster>
  );
}

// The keys a relay lists that no group uses: one is bound to a group, for a key the sync did not make.
function Unbound({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const manage = can(useSession(), "suppliers.manage") && detail.supplier.status !== "removed";
  const [bind, setBind] = useState<AdminSchemas["UpstreamKey"] | null>(null);
  return (
    <AdminCard layout="table" title={t("upstream.unbound")}>
      <UnboundKeys
        keys={detail.unbound_keys}
        onOpen={manage ? (open) => open.kind === "bind" && setBind(open.key) : undefined}
      />
      {bind ? (
        <BindKeyDialog
          supplier={detail.supplier}
          upstreamKey={bind}
          groups={detail.groups.filter((group) => group.selected)}
          onClose={() => setBind(null)}
        />
      ) : null}
    </AdminCard>
  );
}
