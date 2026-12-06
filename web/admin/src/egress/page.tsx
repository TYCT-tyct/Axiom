import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { DataTable } from "@axiom/boards/ds";
import { ActionButton, Cluster, DataState, ForbiddenState, Text } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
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
  // Follow the proxy in the fetched list, so a dialog opened on one that was removed meanwhile is not left open.
  const target = editing && editing.kind !== "create" ? proxies.find((p) => p.id === editing.id) : undefined;
  const add = manage ? (
    <ActionButton variant="pri" icon="plus" onClick={() => setEditing({ kind: "create" })}>
      {t("egress.create")}
    </ActionButton>
  ) : undefined;
  return (
    <PageBody title={t("egress.title")} actions={proxies.length ? add : undefined}>
      <section className={proxies.length ? "qcard flush adtc" : "qcard"}>
        <DataState
          query={list}
          isEmpty={(view) => view.data.length === 0}
          empty={
            <div className="stb adstb">
              <h2>{t("egress.empty.title")}</h2>
              <p>{t("egress.empty.body")}</p>
              {add && <div className="stba">{add}</div>}
            </div>
          }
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
      </section>
      {editing?.kind === "create" ? <CreateProxy proxies={proxies} onClose={() => setEditing(undefined)} /> : null}
      {target && editing?.kind === "edit" ? (
        <EditProxy key={target.id} proxy={target} proxies={proxies} onClose={() => setEditing(undefined)} />
      ) : null}
      {target && editing?.kind === "remove" ? (
        <RemoveProxy
          key={target.id}
          proxy={target}
          use={usage(target, proxies, exits.data ?? [])}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
    </PageBody>
  );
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
          cell: (proxy) => (
            <>
              <b className="adb">{proxy.name}</b> <Code>{proxy.id}</Code>
              {proxy.fallback_id && (
                <Text size="sm" tone="muted">
                  {t("egress.fallbackIs", { id: proxy.fallback_id })}
                </Text>
              )}
            </>
          ),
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

// What the credentials' exits say is read apart from the proxies and may still be loading or have failed; the cell then
// says so rather than claiming a proxy is free.
function InUse({ proxy, proxies, exits }: { proxy: Proxy; proxies: readonly Proxy[]; exits: Exits }) {
  const { t } = useTranslation();
  if (!exits.data) return <Text tone="muted">{exits.isError ? t("egress.useUnknown") : "…"}</Text>;
  const use = usage(proxy, proxies, exits.data);
  if (use.credentials + use.fallbackOf === 0) return <Text tone="muted">{t("egress.unused")}</Text>;
  return <Text>{t("egress.used", use)}</Text>;
}
