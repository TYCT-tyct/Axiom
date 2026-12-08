import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { ActionButton, Cluster, DataState, Icon, StatusDot } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { type SupplierView, supplierQuery } from "../queries";
import { StatusDialog } from "../suppliers/dialogs";
import { supplierTone } from "../suppliers/parts";
import { supplierTypesQuery } from "../suppliers/queries";
import { SyncNow } from "../suppliers/sync-now";
import { Lazily } from "../suppliers/tabs";
import { modeOf } from "../suppliers/upstream";
import { TabbedPage, useTabs } from "../tabbed-page";

// Each tab is its own chunk, loaded when it opens.
const Groups = lazy(() => import("../suppliers/groups-tab"));
const Models = lazy(() => import("../suppliers/supplier-models-tab"));
const Keys = lazy(() => import("../suppliers/supplier-keys-tab"));
const Sync = lazy(() => import("../suppliers/sync-tab"));
const Settings = lazy(() => import("../suppliers/settings-tab"));

type Tab = "groups" | "models" | "keys" | "sync" | "settings";

// The tabs of each kind of account (adPg_supplier): a relay has 分组, 模型, 令牌, 对账 and 设置; a custom API and a cloud
// account have 概况 (their one line), 模型, Key and 设置, as only a relay is synced. A tab the kind has not got (an old
// link's 对账 on a cloud account) opens the first.
export function tabsOf(relay: boolean): readonly { key: Tab; label: string }[] {
  return relay
    ? [
        { key: "groups", label: "upstream.detail.tabs.groups" },
        { key: "models", label: "upstream.detail.tabs.models" },
        { key: "keys", label: "upstream.detail.tabs.tokens" },
        { key: "sync", label: "upstream.detail.tabs.sync" },
        { key: "settings", label: "upstream.detail.tabs.settings" },
      ]
    : [
        { key: "groups", label: "upstream.detail.tabs.overview" },
        { key: "models", label: "upstream.detail.tabs.models" },
        { key: "keys", label: "upstream.detail.tabs.keys" },
        { key: "settings", label: "upstream.detail.tabs.settings" },
      ];
}

// One upstream account (adPg_supplier): its tabs by kind, with 同步 for a relay and 暂停接流量 beside the title.
export default function SupplierPage() {
  const { supplierId } = useParams({ from: "/app/suppliers/$supplierId" });
  const detail = useQuery(supplierQuery(supplierId));
  return (
    <DataState query={detail} page>
      {(data) => <Channel detail={data} />}
    </DataState>
  );
}

function Channel({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const search = useSearch({ from: "/app/suppliers/$supplierId" });
  const { supplier } = detail;
  const relay = modeOf(supplier) === "relay";
  const types = useQuery(supplierTypesQuery);
  const system = types.data?.data.find((type) => type.kind === supplier.kind)?.name ?? supplier.kind;
  const own = tabsOf(relay);
  const tab: Tab = own.find((one) => one.key === search.tab)?.key ?? "groups";
  const tabs = useTabs(
    "/suppliers/$supplierId",
    own.map((one) => ({ key: one.key, label: t(one.label as "upstream.detail.tabs.groups") })),
    tab,
    { supplierId: supplier.id },
  );
  return (
    <TabbedPage
      title={supplier.name}
      tag={<StatusDot tone={supplierTone[supplier.status]}>{t(`suppliers.state.${supplier.status}`)}</StatusDot>}
      lede={`${t(`upstream.mode.${modeOf(supplier)}`)}，${system}　${supplier.origin}`}
      label={t("upstream.detail.tabs.label")}
      tabs={tabs}
      actions={<Actions supplier={supplier} />}
    >
      <Lazily>
        {tab === "groups" ? <Groups detail={detail} /> : null}
        {tab === "models" ? <Models detail={detail} endpoint={search.endpoint} /> : null}
        {tab === "keys" ? <Keys detail={detail} credential={search.credential} /> : null}
        {tab === "sync" ? <Sync detail={detail} /> : null}
        {tab === "settings" ? <Settings detail={detail} /> : null}
      </Lazily>
    </TabbedPage>
  );
}

// Back to the list, and 暂停接流量 or 恢复接流量 for a session that may change suppliers.
function Actions({ supplier }: { supplier: AdminSchemas["Supplier"] }) {
  const { t } = useTranslation();
  const manage = can(useSession(), "suppliers.manage");
  const [open, setOpen] = useState<"paused" | "active" | null>(null);
  const pausable = supplier.status === "active" || supplier.status === "low_balance";
  return (
    <Cluster>
      <ActionButton asChild>
        <Link to="/suppliers">
          <Icon name="left" />
          {t("upstream.detail.back")}
        </Link>
      </ActionButton>
      <SyncNow supplier={supplier} />
      {manage && pausable ? (
        <ActionButton onClick={() => setOpen("paused")}>{t("upstream.detail.pause")}</ActionButton>
      ) : null}
      {manage && supplier.status === "paused" ? (
        <ActionButton onClick={() => setOpen("active")}>{t("upstream.detail.resume")}</ActionButton>
      ) : null}
      {open ? <StatusDialog supplier={supplier} to={open} onClose={() => setOpen(null)} /> : null}
    </Cluster>
  );
}

export { default as messages } from "../locales/suppliers";
