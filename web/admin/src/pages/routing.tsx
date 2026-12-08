import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { loadTranslatedPage } from "../locales/load-page";
import { sourceClassesQuery } from "../queries";
import { usePageScope } from "../setting-rows";
import { Lazily } from "../suppliers/tabs";
import { TabbedPage, useTabs } from "../tabbed-page";

// The most source classes there can be (the limit the create dialog tells).
const maxClasses = 32;

const ByModel = lazy(() => loadTranslatedPage(import("../suppliers/by-model-tab")));
const PresetsTab = lazy(() => import("../routing/presets-tab"));
// What the head of the page offers on the tabs that make something. It stays out of this chunk: the presets it opens share
// their parts with the tab, which would then wait for the whole page.
const HeadAction = lazy(() => import("../routing/head-action"));
const DefaultsTab = lazy(() => import("../routing/defaults-tab"));
const SourceClasses = lazy(() => import("./source-classes"));

// Routing in the admin's one page (adPg_routing in admin_pages_b.js): the models and the lines that serve them, the
// presets that say where a request goes first and where next, what the layers hold together, and the source classes
// lines are told apart by.
export default function Routing() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/app/routing" });
  const tab: "models" | "presets" | "defaults" | "sources" = search.tab ?? "models";
  const [addingSource, setAddingSource] = useState(false);
  const [addingPreset, setAddingPreset] = useState(false);
  const classes = useQuery({ ...sourceClassesQuery, enabled: tab === "sources" });
  const full = (classes.data?.classes.length ?? 0) >= maxClasses;
  const reach = usePageScope("platform");
  const tabs = useTabs(
    "/routing",
    [
      { key: "models", label: t("routingPresets.tabs.models") },
      { key: "presets", label: t("routingPresets.tabs.presets") },
      { key: "defaults", label: t("routingPresets.tabs.defaults") },
      { key: "sources", label: t("routingPresets.tabs.sources") },
    ],
    tab,
  );
  return (
    <TabbedPage
      title={t("routingPresets.title")}
      label={t("routingPresets.tabs.label")}
      tabs={tabs}
      actions={
        tab === "presets" || tab === "sources" ? (
          <Suspense fallback={null}>
            <HeadAction
              tab={tab}
              onPreset={() => setAddingPreset(true)}
              onSource={() => setAddingSource(true)}
              sourcesFull={full}
              sourcesRead={classes.isSuccess}
            />
          </Suspense>
        ) : undefined
      }
      scope={tab === "defaults" ? reach : undefined}
    >
      <Lazily>
        {tab === "models" ? <ByModel /> : null}
        {tab === "presets" ? (
          <PresetsTab selected={search.preset} adding={addingPreset} onAdded={() => setAddingPreset(false)} />
        ) : null}
        {tab === "defaults" ? <DefaultsTab /> : null}
        {tab === "sources" ? <SourceClasses adding={addingSource} onAdded={() => setAddingSource(false)} /> : null}
      </Lazily>
    </TabbedPage>
  );
}

export { default as messages } from "../locales/routing";
