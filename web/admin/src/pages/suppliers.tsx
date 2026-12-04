import { can, useSession } from "@axiom/app";
import { ActionButton } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAllSuppliers } from "../all-suppliers";
import { NewButton } from "../parts";
import { inboxSummaryQuery } from "../queries";
import { BulkDialog, targetsOf } from "../suppliers/bulk-dialogs";
import { Lazily } from "../suppliers/tabs";
import { TabbedPage, useTabs } from "../tabbed-page";
import { say } from "../toasts";

// Each view is its own chunk, loaded when its tab opens.
const Channels = lazy(() => import("../suppliers/channels-tab"));
const Inbox = lazy(() => import("../suppliers/inbox-tab"));
const Keys = lazy(() => import("../suppliers/keys-tab"));
// 按模型 moves to 路由; until it does, it stays here as the last tab.
const ByModel = lazy(() => import("../suppliers/by-model-tab"));
const AddUpstream = lazy(() => import("../suppliers/add-dialog"));

// 上游 (adPg_suppliers): every upstream account in one table, what wants a decision from any of them, and every key
// across them. A row opens the account's page (pages/supplier.tsx). 全部同步 and 添加上游账号 sit at the top right.
export default function Upstream() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/app/suppliers" });
  const tab: "channels" | "inbox" | "keys" | "models" = search.tab ?? "channels";
  const inbox = useQuery(inboxSummaryQuery);
  const tabs = useTabs(
    "/suppliers",
    [
      { key: "channels", label: t("upstream.tabs.channels") },
      { key: "inbox", label: t("upstream.tabs.inbox"), count: inbox.data?.total || undefined },
      { key: "keys", label: t("upstream.tabs.keys") },
      { key: "models", label: t("upstream.tabs.models") },
    ],
    tab,
  );
  return (
    <TabbedPage
      title={t("upstream.title")}
      label={t("upstream.tabs.label")}
      tabs={tabs}
      actions={
        <>
          <SyncAll />
          <NewButton permission="suppliers.manage" label={t("upstream.add")}>
            {(close) => (
              <Suspense fallback={null}>
                <AddUpstream onClose={close} />
              </Suspense>
            )}
          </NewButton>
        </>
      }
    >
      <Lazily>
        {tab === "channels" ? <Channels /> : null}
        {tab === "inbox" ? <Inbox /> : null}
        {tab === "keys" ? <Keys credential={search.credential} /> : null}
        {tab === "models" ? <ByModel /> : null}
      </Lazily>
    </TabbedPage>
  );
}

// 全部同步 (adA_supSyncAll): a sync of every relay the sync runs for, as one change.
function SyncAll() {
  const { t } = useTranslation();
  const manage = can(useSession(), "suppliers.manage");
  const { suppliers, ready } = useAllSuppliers(manage);
  const [open, setOpen] = useState(false);
  if (!manage) return null;
  const start = () => (targetsOf("sync", suppliers).length > 0 ? setOpen(true) : say(t("upstream.bulk.sync.noneAll")));
  return (
    <>
      <ActionButton icon="status" disabled={!ready} onClick={start}>
        {t("upstream.bulk.syncAll")}
      </ActionButton>
      {open ? (
        <BulkDialog action="sync" all picked={suppliers} onDone={() => undefined} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

export { default as messages } from "../locales/suppliers";
