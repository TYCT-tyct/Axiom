import { ActionButton } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { sourceClassesQuery } from "../queries";
import { DefaultsTab } from "../routing/defaults-tab";
import { PresetsTab } from "../routing/presets-tab";
import { usePageScope } from "../setting-rows";
import { Lazily } from "../suppliers/tabs";
import { TabbedPage, useTabs } from "../tabbed-page";
import SourceClasses from "./source-classes";

// The most source classes there can be (the limit the create dialog tells).
const maxClasses = 32;

const ByModel = lazy(() => import("../suppliers/by-model-tab"));

// Routing in the admin's one page (adPg_routing in admin_pages_b.js): the models and the lines that serve them, the
// presets that say where a request goes first and where next, what the layers hold together, and the source classes
// lines are told apart by.
export default function Routing() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/app/routing" });
  const tab: "models" | "presets" | "defaults" | "sources" = search.tab ?? "models";
  const [addingSource, setAddingSource] = useState(false);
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
        tab === "sources" && classes.isSuccess ? (
          <ActionButton
            variant="pri"
            icon="plus"
            disabled={full}
            title={full ? t("sourceClasses.limitReached") : undefined}
            onClick={() => setAddingSource(true)}
          >
            {t("sourceClasses.add")}
          </ActionButton>
        ) : undefined
      }
      scope={tab === "defaults" ? reach : undefined}
    >
      {tab === "models" ? (
        <Lazily>
          <ByModel />
        </Lazily>
      ) : null}
      {tab === "presets" ? <PresetsTab selected={search.preset} /> : null}
      {tab === "defaults" ? <DefaultsTab /> : null}
      {tab === "sources" ? <SourceClasses adding={addingSource} onAdded={() => setAddingSource(false)} /> : null}
    </TabbedPage>
  );
}

export { default as messages } from "../locales/routing";
