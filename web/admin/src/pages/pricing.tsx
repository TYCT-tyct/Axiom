import { can, useSession } from "@axiom/app";
import { ActionButton, Cluster } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import enRates from "../locales/en/exchange-rates";
import en from "../locales/en/price-policy";
import settingWords from "../locales/settings";
import zhRates from "../locales/zh/exchange-rates";
import zh from "../locales/zh/price-policy";
import { PricePolicy } from "../pricing/price-policy";
import { PricesTab } from "../pricing/prices-tab";
import { PublishAllDialog } from "../pricing/publish-all";
import { newRule, RulesTab } from "../pricing/rules-tab";
import { openCount, waitingOf } from "../pricing/standing";
import { publicationsQuery } from "../queries";
import { usePageScope } from "../setting-rows";
import { TabbedPage, useTabs } from "../tabbed-page";
import ExchangeRates, { useAddInHead } from "./exchange-rates";

// The policy tab's rows are registered settings (settings-registry.ts), in the settings' words.
export const messages = {
  zh: { pricePolicy: zh, exchangeRates: zhRates, ...settingWords.zh },
  en: { pricePolicy: en, exchangeRates: enRates, ...settingWords.en },
};

// What the top right offers: the preview and a new rule on the rules tab, a new pair on the rates tab, publishing the
// waiting prices on the sale tab.
function Actions({
  tab,
  manage,
  waiting,
  onNewRule,
  onPreview,
  onAddRate,
  onPublishAll,
}: {
  tab: string;
  manage: boolean;
  waiting: number;
  onNewRule: () => void;
  onPreview: () => void;
  onAddRate: () => void;
  onPublishAll: () => void;
}) {
  const { t } = useTranslation();
  if (tab === "rules") {
    return (
      <Cluster>
        <ActionButton onClick={onPreview}>{t("pricing.preview.open")}</ActionButton>
        {manage ? (
          <ActionButton variant="pri" icon="plus" onClick={onNewRule}>
            {t("pricing.rule.new")}
          </ActionButton>
        ) : null}
      </Cluster>
    );
  }
  if (!manage) return null;
  if (tab === "rates") {
    return (
      <ActionButton variant="pri" icon="plus" onClick={onAddRate}>
        {t("exchangeRates.add")}
      </ActionButton>
    );
  }
  return tab === "prices" && waiting > 0 ? (
    <ActionButton variant="pri" onClick={onPublishAll}>
      {t("pricing.publish.allTitle", { count: waiting })}
    </ActionButton>
  ) : null;
}

const tabsOf = (t: TFunction<"admin">, open: number) => [
  { key: "prices" as const, label: t("pricing.tabs.prices"), count: open || undefined },
  { key: "rules" as const, label: t("pricing.tabs.rules") },
  { key: "rates" as const, label: t("pricing.tabs.rates") },
  { key: "policy" as const, label: t("pricing.tabs.policy") },
];

// Pricing in the admin's one page (adPg_pricing in admin_pages_b.js): the sale prices and what is waiting to be
// published, the rules they are made by, the exchange rates costs are turned into the site's currency with, and the
// policy every publication is held to.
export default function Pricing() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = useSearch({ from: "/app/pricing" });
  const tab: "prices" | "rules" | "rates" | "policy" = search.tab ?? "prices";
  const manage = can(useSession(), "pricing.manage");
  const addInHead = useAddInHead();
  const platform = usePageScope("platform");
  // What is being edited is the rule with this ID as the page has it now; the dialog is the rules tab's.
  const [editing, setEditing] = useState<string | null>(null);
  const [publishingAll, setPublishingAll] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [addingRate, setAddingRate] = useState(false);
  // The sale tab's badge and 发布 N 个新售价 are of the publication list the tab itself reads.
  const publications = useQuery(publicationsQuery).data?.data ?? [];
  const waiting = waitingOf(publications);
  const tabs = useTabs("/pricing", tabsOf(t, openCount(publications)), tab);
  return (
    <TabbedPage
      title={t("nav.pricing")}
      label={t("pricing.tabs.label")}
      tabs={tabs}
      scope={tab === "policy" ? platform : undefined}
      actions={
        // A phone's head holds nothing on the rates tab, so it takes no room above the tabs (useAddInHead).
        tab === "rates" && !(manage && addInHead) ? undefined : (
          <Actions
            tab={tab}
            manage={manage}
            waiting={waiting.length}
            onNewRule={() => setEditing(newRule)}
            onPreview={() => setPreviewing(true)}
            onAddRate={() => setAddingRate(true)}
            onPublishAll={() => setPublishingAll(true)}
          />
        )
      }
    >
      {tab === "prices" ? (
        <PricesTab
          selected={search.price}
          onRules={() => void navigate({ to: "/pricing", search: { tab: "rules" } })}
        />
      ) : tab === "rules" ? (
        <RulesTab
          editing={editing}
          onEdit={setEditing}
          previewing={previewing}
          onPreviewClose={() => setPreviewing(false)}
        />
      ) : tab === "rates" ? (
        <ExchangeRates adding={addingRate} onAdded={() => setAddingRate(false)} />
      ) : (
        <PricePolicy />
      )}
      {publishingAll ? <PublishAllDialog rows={waiting} onClose={() => setPublishingAll(false)} /> : null}
    </TabbedPage>
  );
}
