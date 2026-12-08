import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useReadSession } from "@axiom/app";
import { AdminSegment, SettingRow } from "@axiom/boards/ds";
import { CopyButton, DataState, Mono } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { buildVersion } from "../brand";
import { modelPricesChangeUnconfirmed } from "../model-prices";
import { adminActionSettingsQuery, siteBrandQuery, siteSettingsQuery, systemSettingsQuery } from "../queries";
import { OptionalView, SettingsCard, SwitchSetting, TextSetting } from "../setting-rows";
import { DraftRow, type SettingValue, useSettingDrafts } from "../settings-drafts";
import { SettingsLayout } from "../settings-layout";
import { BrandPreviewRow, brandValid } from "../site-brand";
import { SiteContentPage } from "../site-content-page";
import { LogoRow } from "../site-logo";
import { helpLinkValid, nameEditable, siteSettingsInput, writeSiteSettings } from "../site-settings-write";
import { say } from "../toasts";

type SiteId = AdminSchemas["SiteId"];
type Billing = NonNullable<AdminSchemas["SiteSettings"]["billing_preference"]>;
type Key =
  | "site.name"
  | "site.color"
  | "site.pricesPublic"
  | "site.billing"
  | "site.reasonRequired"
  | "site.confirmByName"
  | HelpKey;

// The help links, by the draft that edits each and the field of the contract that stores it.
const helpFields = {
  "site.docsUrl": "docs_url",
  "site.statusUrl": "status_url",
  "site.contactUrl": "contact_url",
} as const;
type HelpKey = keyof typeof helpFields;
const helpKeys = Object.keys(helpFields) as HelpKey[];

const billings: readonly Billing[] = ["subscription_first", "wallet_first", "subscription_only", "wallet_only"];

export default function SiteSettingsPage() {
  const { t } = useTranslation();
  return (
    <SiteContentPage route="s-site" title={t("shell.nav.site")} scope="site">
      {(siteId) => <Views siteId={siteId} />}
    </SiteContentPage>
  );
}

function Views({ siteId }: { siteId: SiteId }) {
  const system = useQuery(systemSettingsQuery(siteId));
  const settings = useQuery(siteSettingsQuery(siteId));
  const brand = useQuery(siteBrandQuery(siteId));
  const actions = useQuery(adminActionSettingsQuery);
  return (
    <DataState query={system}>
      {(systemView) => (
        <DataState query={settings}>
          {(settingsView) => (
            <OptionalView query={brand}>
              {(brandView) => (
                <OptionalView query={actions}>
                  {(actionsView) => (
                    <Rows
                      siteId={siteId}
                      system={systemView}
                      settings={settingsView}
                      brand={brandView?.brand_color}
                      actions={actionsView}
                    />
                  )}
                </OptionalView>
              )}
            </OptionalView>
          )}
        </DataState>
      )}
    </DataState>
  );
}

type RowsProps = {
  siteId: SiteId;
  system: AdminSchemas["SystemSettings"];
  settings: AdminSchemas["SiteSettingsView"];
  // undefined where the node has no brand operation
  brand: string | undefined;
  // undefined where the node has no admin action settings
  actions: AdminSchemas["AdminActionSettings"] | undefined;
};

function savedOf({ system, settings, brand, actions }: RowsProps): Record<Key, SettingValue> {
  const { settings: own, defaults } = settings;
  return {
    "site.name": system.name ?? "",
    "site.color": brand ?? "",
    "site.pricesPublic": own.model_prices_public ?? defaults.model_prices_public ?? true,
    "site.billing": own.billing_preference ?? defaults.billing_preference ?? "subscription_first",
    "site.reasonRequired": actions?.reason_required === true,
    "site.confirmByName": actions?.confirm_by_name === true,
    "site.docsUrl": own.help_links?.docs_url ?? "",
    "site.statusUrl": own.help_links?.status_url ?? "",
    "site.contactUrl": own.help_links?.contact_url ?? "",
  };
}

const actionSettingsOf = (values: Partial<Record<Key, SettingValue>>) => ({
  reason_required: values["site.reasonRequired"] === true,
  confirm_by_name: values["site.confirmByName"] === true,
});

function useSiteDrafts(props: RowsProps) {
  const { t } = useTranslation();
  const { siteId, settings } = props;
  const saved = savedOf(props);
  const readSession = useReadSession();
  return useSettingDrafts<Key>({
    scope: `settings:site:${siteId}`,
    saved,
    check: (key, value) => {
      if (key === "site.name") return typeof value === "string" && value.trim() !== "" && value.trim().length <= 100;
      if (key in helpFields) return helpLinkValid(String(value).trim());
      return key !== "site.color" || brandValid(String(value));
    },
    show: (key, value) => {
      if (key === "site.billing") return t(`settings.billing.values.${value as Billing}`);
      return (key === "site.color" || key in helpFields) && value === "" ? t("drafts.default") : undefined;
    },
    writes: {
      // The forms of every page read the requirement from the session, so it is read again once the switch is saved.
      setAdminActionSettings: async (values, { reason, key }) => {
        const sent = await unwrapChange(
          adminApi.PUT("/api/admin/v1/settings/admin-actions", {
            params: { header: { "Idempotency-Key": key } },
            body: { ...actionSettingsOf(values), reason },
          }),
        );
        await readSession();
        return sent;
      },
      setSystemSettings: (values, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/sites/{site_id}/system-settings", {
            params: { path: { site_id: siteId }, header: { "Idempotency-Key": key } },
            body: { settings: siteSettingsInput(String(values["site.name"]).trim()), reason },
          }),
        ),
      updateSiteBrand: (values, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/sites/{site_id}/brand", {
            params: { path: { site_id: siteId }, header: { "Idempotency-Key": key } },
            body: { brand_color: String(values["site.color"]).trim().toLowerCase(), reason },
          }),
        ),
      updateSiteSettings: async (values, context) => {
        const patch: AdminSchemas["SiteSettings"] = {};
        if (values["site.pricesPublic"] !== saved["site.pricesPublic"]) {
          patch.model_prices_public = values["site.pricesPublic"] === true;
        }
        if (values["site.billing"] !== saved["site.billing"]) {
          patch.billing_preference = values["site.billing"] as Billing;
        }
        if (helpKeys.some((key) => values[key] !== saved[key])) {
          // All three go together: the server replaces the links whole, and an empty one is not set.
          patch.help_links = Object.fromEntries(helpKeys.map((key) => [helpFields[key], String(values[key]).trim()]));
        }
        const sent = await writeSiteSettings(siteId, settings, patch, context);
        // A node of the release before drops the switch and answers 200 without it: the row then shows what is stored,
        // and this says why it went back.
        if (modelPricesChangeUnconfirmed(settings, patch, sent.data)) {
          say(t("settings.publicPrices.notSaved"), { kind: "bad" });
        }
        return sent;
      },
    },
  });
}

function Rows(props: RowsProps) {
  const { t } = useTranslation();
  const drafts = useSiteDrafts(props);
  const { system, settings, brand, siteId, actions } = props;
  return (
    <SettingsLayout drafts={drafts} page="site" siteId={siteId}>
      <SettingsCard scope="site" title={t("settings.pages.site.brand")} lede={t("settings.pages.site.brandLede")}>
        <TextSetting drafts={drafts} setting="site.name" width={240} disabled={!nameEditable(system)} />
        <LogoRow siteId={siteId} />
        {brand === undefined ? null : (
          <>
            <TextSetting drafts={drafts} setting="site.color" width={128} mono swatch maxLength={7} />
            <BrandPreviewRow color={String(drafts.value("site.color"))} />
          </>
        )}
      </SettingsCard>
      <SettingsCard scope="site" title={t("settings.pages.site.billing")}>
        <SwitchSetting
          drafts={drafts}
          setting="site.pricesPublic"
          disabled={settings.defaults.model_prices_public === undefined}
        />
        <DraftRow drafts={drafts} setting="site.billing">
          <AdminSegment
            label={drafts.label("site.billing")}
            value={drafts.value("site.billing") as Billing}
            options={billings.map((value) => ({ value, label: t(`settings.billing.values.${value}`) }))}
            onChange={(value) => drafts.set("site.billing", value)}
          />
        </DraftRow>
      </SettingsCard>
      {actions === undefined ? null : (
        <SettingsCard
          scope="platform"
          title={t("settings.pages.site.actions")}
          lede={t("settings.pages.site.actionsLede")}
        >
          <SwitchSetting drafts={drafts} setting="site.reasonRequired" />
          <SwitchSetting drafts={drafts} setting="site.confirmByName" />
        </SettingsCard>
      )}
      <SettingsCard scope="site" title={t("settings.pages.site.help")} lede={t("settings.pages.site.helpLede")}>
        {helpKeys.map((key) => (
          <TextSetting
            key={key}
            drafts={drafts}
            setting={key}
            width={360}
            mono
            maxLength={500}
            placeholder="https://"
          />
        ))}
      </SettingsCard>
      <SiteAbout siteId={siteId} />
    </SettingsLayout>
  );
}

function SiteAbout({ siteId }: { siteId: SiteId }) {
  const { t } = useTranslation();
  const version = buildVersion();
  return (
    <SettingsCard scope="site" title={t("settings.pages.site.about")}>
      {version ? (
        <SettingRow title={t("settings.pages.site.version")}>
          <Mono>{version}</Mono>
        </SettingRow>
      ) : null}
      <SettingRow title={t("settings.pages.site.id")} detail={t("settings.pages.site.idDetail")}>
        <Mono>{siteId}</Mono>
        <CopyButton text={siteId} label={t("settings.pages.site.copyId")} />
      </SettingRow>
    </SettingsCard>
  );
}

export { default as messages } from "../locales/settings";
