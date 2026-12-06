import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, CellTitle, DataTable } from "@axiom/boards/ds";
import { ActionButton, Cluster, DataState, ForbiddenState, Text } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminEmpty } from "../../../packages/boards/src/ds-admin-supply";
import en from "../locales/en/egress";
import zh from "../locales/zh/egress";
import { Code, PageBody, State } from "../parts";
import { egressProxiesQuery } from "../suppliers/egress";
import { CreateProxy, EditProxy, RemoveProxy } from "./dialogs";
import { credentialExitsQuery } from "./queries";
import { usage } from "./read";

export const messages = { zh: { egress: zh }, en: { egress: en } };

type Proxy = AdminSchemas["EgressProxy"];
type Exits = { data?: string[]; isError: boolean };
type Editing = { kind: "create" } | { kind: "edit" | "remove"; id: string };

// EgressProxies is where the platform's egress proxies are added, changed and removed (suppliers.md「出口代理」); a
// key's exit is picked from them on the key's own page.
export default function EgressProxies() {
  const { t } = useTranslation();
  const session = useSession();
  return can(session, "suppliers.view") ? (
    <Proxies manage={can(session, "suppliers.manage")} />
  ) : (
    <PageBody title={t("egress.title")}>
      <ForbiddenState />
    </PageBody>
  );
}

function Proxies({ manage }: { manage: boolean }) {
  const { t } = useTranslation();
  const list = useQuery(egressProxiesQuery);
  const exits = useQuery(credentialExitsQuery);
  const [editing, setEditing] = useState<Editing>();
  const proxies = list.data?.data ?? [];
  const add = manage ? (
    <ActionButton variant="pri" icon="plus" onClick={() => setEditing({ kind: "create" })}>
      {t("egress.create")}
    </ActionButton>
  ) : undefined;
  return (
    <PageBody title={t("egress.title")} actions={proxies.length ? add : undefined}>
      <AdminCard layout={proxies.length ? "table" : "plain"}>
        <DataState
          query={list}
          isEmpty={(view) => view.data.length === 0}
          empty={<AdminEmpty title={t("egress.empty.title")} description={t("egress.empty.body")} action={add} />}
        >
          {(view) => (
            <ProxyTable
              proxies={view.data}
              exits={exits}
              manage={manage}
              open={(kind, id) => setEditing({ kind, id })}
            />
          )}
        </DataState>
      </AdminCard>
      {editing && <ProxyDialog editing={editing} proxies={proxies} exits={exits} close={() => setEditing(undefined)} />}
    </PageBody>
  );
}

function ProxyDialog({
  editing,
  proxies,
  exits,
  close,
}: {
  editing: Editing;
  proxies: Proxy[];
  exits: Exits;
  close: () => void;
}) {
  if (editing.kind === "create") return <CreateProxy proxies={proxies} onClose={close} />;
  const target = proxies.find((proxy) => proxy.id === editing.id);
  if (!target) return null;
  if (editing.kind === "edit") return <EditProxy key={target.id} proxy={target} proxies={proxies} onClose={close} />;
  return <RemoveProxy key={target.id} proxy={target} use={usage(target, proxies, exits.data ?? [])} onClose={close} />;
}

function ProxyTable({
  proxies,
  exits,
  manage,
  open,
}: {
  proxies: readonly Proxy[];
  exits: Exits;
  manage: boolean;
  open: (kind: "edit" | "remove", id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <DataTable
      label={t("egress.listTitle")}
      rows={proxies}
      rowKey={(proxy) => proxy.id}
      columns={[
        {
          key: "name",
          header: t("egress.name"),
          cell: (proxy) => <ProxyName proxy={proxy} />,
        },
        { key: "scheme", header: t("egress.scheme"), cell: (proxy) => <Code>{proxy.scheme}</Code> },
        {
          key: "address",
          header: t("egress.address"),
          from: "sm",
          cell: (proxy) => <Code>{`${proxy.host.includes(":") ? `[${proxy.host}]` : proxy.host}:${proxy.port}`}</Code>,
        },
        {
          key: "use",
          header: t("egress.inUse"),
          from: "lg",
          cell: (proxy) => <InUse proxy={proxy} proxies={proxies} exits={exits} />,
        },
        {
          key: "status",
          header: t("egress.status"),
          cell: (proxy) => (
            <State tone={proxy.status === "active" ? "good" : "neutral"}>{t(`egress.statuses.${proxy.status}`)}</State>
          ),
        },
        ...(manage
          ? [
              {
                key: "actions",
                header: "",
                cell: (proxy: Proxy) => (
                  <Cluster>
                    <ActionButton size="sm" onClick={() => open("edit", proxy.id)}>
                      {t("egress.edit")}
                    </ActionButton>
                    <ActionButton size="sm" onClick={() => open("remove", proxy.id)}>
                      {t("egress.remove")}
                    </ActionButton>
                  </Cluster>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}

function ProxyName({ proxy }: { proxy: Proxy }) {
  const { t } = useTranslation();
  return (
    <>
      <CellTitle>{proxy.name}</CellTitle> <Code>{proxy.id}</Code>
      {proxy.fallback_id && (
        <Text size="sm" tone="muted">
          {t("egress.fallbackIs", { id: proxy.fallback_id })}
        </Text>
      )}
    </>
  );
}

// What the credentials' exits say is read apart from the proxies and may still be loading or have failed; the cell then
// says so rather than claiming a proxy is free.
function InUse({ proxy, proxies, exits }: { proxy: Proxy; proxies: readonly Proxy[]; exits: Exits }) {
  const { t } = useTranslation();
  if (!exits.data) return <Text tone="muted">{exits.isError ? t("egress.useUnknown") : "…"}</Text>;
  const use = usage(proxy, proxies, exits.data);
  if (use.credentials + use.fallbackOf === 0) return <Text tone="muted">{t("egress.unused")}</Text>;
  return <Text>{t("egress.used", use)}</Text>;
}
