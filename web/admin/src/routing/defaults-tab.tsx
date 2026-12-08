import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { DataState } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isProblem } from "../change";
import { selectable } from "../preset-dialogs";
import {
  accountQuery,
  layerDefaultQuery,
  layerPresetsQuery,
  type PresetLayer,
  routingLimitsQuery,
  routingSuspensionQuery,
} from "../queries";
import { usePresetsHold } from "../routing-hold";
import { type LimitField, limitFields, limitsOf, limitText } from "../routing-limits";
import { SuspendedNotice } from "../routing-suspension";
import { NumberSetting, OptionalView, PageScope, PickSetting, SettingsCard, SwitchSetting } from "../setting-rows";
import { type SettingDrafts, SettingsSubmit, type SettingValue, useSettingDrafts } from "../settings-drafts";

type Preset = AdminSchemas["RoutingPreset"];
type Default = AdminSchemas["RoutingDefault"];
type Key = "routing.platformDefault" | "routing.siteDefault" | "routing.paused" | LimitField["key"];
type Views = {
  siteId: AdminSchemas["SiteId"];
  currency: string;
  manage: boolean;
  platform: { view: Default; presets: Preset[] };
  site: { view: Default; presets: Preset[] };
  suspension: AdminSchemas["RoutingPresetSuspension"] | undefined;
  limits: AdminSchemas["RoutingPresetLimitsView"] | undefined;
};

// DefaultsTab is what the layers hold together, as the board's three cards of rows edited in place: the preset each
// layer's new keys take, the switch that suspends presets, and how many presets each layer may have
// (docs/domains/routing.md「路由预设」). A node of a release before the switch or the limits leaves that card out.
export default function DefaultsTab() {
  const owner = useQuery(accountQuery(useSession().account));
  return (
    <DataState query={owner}>
      {(account) => <Layers siteId={account.site_id} currency={account.balance.balance.currency} />}
    </DataState>
  );
}

function Layers({ siteId, currency }: { siteId: AdminSchemas["SiteId"]; currency: string }) {
  const manage = can(useSession(), "sites.manage");
  const site: PresetLayer = { scope: "site", siteId };
  const platformDefault = useQuery(layerDefaultQuery({ scope: "platform" }));
  const siteDefault = useQuery(layerDefaultQuery(site));
  const platformPresets = useQuery(layerPresetsQuery({ scope: "platform" })).data?.data ?? [];
  const sitePresets = useQuery(layerPresetsQuery(site)).data?.data ?? [];
  const suspended = useQuery(routingSuspensionQuery);
  const limited = useQuery(routingLimitsQuery);
  return (
    <DataState query={platformDefault}>
      {(platform) => (
        <DataState query={siteDefault}>
          {(own) => (
            <OptionalView query={suspended}>
              {(suspension) => (
                <OptionalView query={limited}>
                  {(limits) => (
                    <Rows
                      {...{ siteId, currency, manage, suspension, limits }}
                      platform={{ view: platform, presets: platformPresets }}
                      site={{ view: own, presets: [...sitePresets, ...platformPresets] }}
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

// What the rows show: a default's preset ID (empty for none), the switch, and each limit as the number the server holds
// or the default in code, in the row's unit. A card the node lacks has no rows, so its values are left out.
function savedOf({ platform, site, suspension, limits }: Views): Record<Key, SettingValue> {
  const saved: Partial<Record<Key, SettingValue>> = {
    "routing.platformDefault": platform.view.preset_id ?? "",
    "routing.siteDefault": site.view.preset_id ?? "",
  };
  if (suspension) saved["routing.paused"] = suspension.suspended;
  if (limits) for (const field of limitFields) saved[field.key] = limitText(field, limits);
  return saved as Record<Key, SettingValue>;
}

// Whether a limit's text can be sent: empty (left to the default in code) or a whole number in the field's bounds.
function limitValid(key: Key, value: SettingValue) {
  const field = limitFields.find((one) => one.key === key);
  if (!field) return true;
  if (typeof value !== "string" || value.trim() === "") return value === "";
  const number = Number(value);
  return number >= field.min && number <= field.max && Number.isInteger(number * field.unit);
}

function useDefaultsDrafts(views: Views) {
  const { t } = useTranslation();
  const { platform, site, limits } = views;
  const nameOf = (id: SettingValue) =>
    id === ""
      ? t("routingPresets.defaults.none.platform")
      : ([...platform.presets, ...site.presets].find((p) => p.id === id)?.name ?? String(id));
  return useSettingDrafts<Key>({
    scope: `settings:routing:${views.siteId}`,
    saved: savedOf(views),
    check: limitValid,
    show: (key, value) => {
      if (key === "routing.platformDefault" || key === "routing.siteDefault") return nameOf(value);
      return value === "" ? t("drafts.default") : undefined;
    },
    writes: {
      setPlatformRoutingDefault: (values, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/settings/routing", {
            params: { header: { "Idempotency-Key": key } },
            body: {
              preset_id: String(values["routing.platformDefault"]) || null,
              version: platform.view.version,
              reason,
            },
          }),
        ),
      setSiteRoutingDefault: (values, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/sites/{site_id}/routing-default", {
            params: { path: { site_id: views.siteId }, header: { "Idempotency-Key": key } },
            body: { preset_id: String(values["routing.siteDefault"]) || null, version: site.view.version, reason },
          }),
        ),
      setRoutingPresetSuspension: (values, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/settings/routing-suspension", {
            params: { header: { "Idempotency-Key": key } },
            body: { suspended: values["routing.paused"] === true, reason },
          }),
        ),
      setRoutingPresetLimits: (values, { reason, key }) => {
        const sent = limitsOf(
          limits as NonNullable<Views["limits"]>,
          (field) => String(values[field.key]),
          t("routingPresets.limits.invalid"),
        );
        if (isProblem(sent)) throw new Error(sent.problem);
        return unwrapChange(
          adminApi.PUT("/api/admin/v1/settings/routing-limits", {
            params: { header: { "Idempotency-Key": key } },
            body: { limits: sent, rev: (limits as NonNullable<Views["limits"]>).rev, reason },
          }),
        );
      },
    },
  });
}

// The options a default may point at, as the server checks them, and the saved one if it is not among them (shown by ID).
function optionsOf(layer: PresetLayer, view: Default, presets: Preset[], currency: string, none: string) {
  const own = presets.filter((preset) => selectable(layer, preset, currency));
  const held = view.preset_id;
  const lost = held !== undefined && !own.some((preset) => preset.id === held) ? [{ value: held, label: held }] : [];
  return [{ value: "", label: none }, ...lost, ...own.map((preset) => ({ value: preset.id, label: preset.name }))];
}

// The board's five rows first (the live limit of each layer, then the versions kept), then the numbers it does not draw.
const first = [
  "routing.platformActive",
  "routing.siteActive",
  "routing.accountActive",
  "routing.workspaceActive",
  "routing.kept",
];
const shownOrder = [
  ...first.flatMap((key) => limitFields.filter((field) => field.key === key)),
  ...limitFields.filter((field) => !first.includes(field.key)),
];

function LimitRows({ drafts, readOnly }: { drafts: SettingDrafts<Key>; readOnly: boolean }) {
  const { t } = useTranslation();
  const unit = (field: LimitField) =>
    field.key === "routing.globalBytes" ? "MiB" : field.key === "routing.kept" ? t("unit.versions") : t("unit.count");
  return (
    <SettingsCard scope="platform" title={t("routingPresets.limits.title")}>
      {shownOrder.map((field) => (
        <NumberSetting
          key={field.key}
          drafts={drafts}
          setting={field.key}
          unit={unit(field)}
          min={field.min}
          max={field.max}
          disabled={readOnly}
        />
      ))}
    </SettingsCard>
  );
}

function Rows(views: Views) {
  const { t } = useTranslation();
  const { siteId, currency, manage, platform, site, suspension, limits } = views;
  const drafts = useDefaultsDrafts(views);
  const hold = usePresetsHold();
  const readOnly = !manage;
  return (
    <PageScope.Provider value="platform">
      <SuspendedNotice />
      <SettingsCard scope="platform" title={t("routingPresets.defaults.card")} lede={t("routingPresets.defaults.lede")}>
        <PickSetting
          drafts={drafts}
          setting="routing.platformDefault"
          disabled={readOnly || hold.disabled}
          title={hold.title}
          options={optionsOf(
            { scope: "platform" },
            platform.view,
            platform.presets,
            currency,
            t("routingPresets.defaults.none.platform"),
          )}
        />
        <PickSetting
          drafts={drafts}
          setting="routing.siteDefault"
          disabled={readOnly || hold.disabled}
          title={hold.title}
          options={optionsOf(
            { scope: "site", siteId },
            site.view,
            site.presets,
            currency,
            t("routingPresets.defaults.none.site"),
          )}
        />
      </SettingsCard>
      {suspension ? (
        <SettingsCard scope="platform" title={t("routingPresets.suspension.card")}>
          <SwitchSetting drafts={drafts} setting="routing.paused" disabled={readOnly} />
        </SettingsCard>
      ) : null}
      {limits ? <LimitRows drafts={drafts} readOnly={readOnly} /> : null}
      <SettingsSubmit drafts={drafts} />
    </PageScope.Provider>
  );
}
