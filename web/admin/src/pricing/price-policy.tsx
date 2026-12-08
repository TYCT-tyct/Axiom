import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { DataState, EmptyState } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { publicationsQuery } from "../queries";
import { NumberSetting, PageScope, SettingsCard } from "../setting-rows";
import { SettingsSubmit, type SettingValue, useSettingDrafts } from "../settings-drafts";
import { formatTargetRate, parseTargetRate } from "../targets";
import { percentOfRatio, ratioOfPercent } from "./ratio";

type Policy = AdminSchemas["PricePolicy"];
type Key = "pricing.floor" | "pricing.change" | "pricing.up" | "pricing.byok";

// The policy every publication is held to, as the design's three cards of rows edited in place (adPg_pricing's
// policy tab): the floor under cost, how far a reference price moves before a new price and how far one goes up at a
// time, and the fee on calls an account's own key serves. The rows submit together, as a settings page's do.
export function PricePolicy() {
  const { t } = useTranslation();
  const query = useQuery(publicationsQuery);
  return (
    <DataState query={query} isEmpty={({ policy }) => !policy} empty={<EmptyState title={t("pricePolicy.empty")} />}>
      {({ policy }) => (policy ? <Rows policy={policy} /> : null)}
    </DataState>
  );
}

// What the rows show: the multiplier as it is stored, the two ratios and the fee as percentages.
const savedOf = (policy: Policy): Record<Key, SettingValue> => ({
  "pricing.floor": policy.floor_multiplier ?? "",
  "pricing.change": policy.change_ratio === undefined ? "" : percentOfRatio(policy.change_ratio),
  "pricing.up": policy.max_increase_ratio === undefined ? "" : percentOfRatio(policy.max_increase_ratio),
  "pricing.byok": policy.byok_fee_bps === undefined ? "" : formatTargetRate(policy.byok_fee_bps).slice(0, -1),
});

// The bounds the server holds a policy to (billing.SetPricePolicy): the floor 1 to 10 times cost, each ratio 0 to 10,
// the fee 0 to 100%.
function inputOf(
  values: Record<Key, SettingValue>,
  rev: number,
): Omit<AdminSchemas["PricePolicyInput"], "reason"> | null {
  const floor = String(values["pricing.floor"]).trim();
  const change = ratioOfPercent(String(values["pricing.change"]));
  const up = ratioOfPercent(String(values["pricing.up"]));
  const byok = String(values["pricing.byok"]).trim();
  const fee = byok ? parseTargetRate(byok) : undefined;
  if (!/^\d{1,2}(\.\d{1,15})?$/.test(floor) || Number(floor) < 1 || Number(floor) > 10) return null;
  if (change === null || up === null || fee === null) return null;
  return { rev, floor_multiplier: floor, change_ratio: change, max_increase_ratio: up, byok_fee_bps: fee };
}

// Whether a row's value can be sent, judged alone: the other rows at values that always can.
const one = (key: Key, value: SettingValue) => {
  const values = { "pricing.floor": "1", "pricing.change": "0", "pricing.up": "0", "pricing.byok": "", [key]: value };
  return inputOf(values, 0) !== null;
};

function Rows({ policy }: { policy: Policy }) {
  const { t } = useTranslation();
  const rev = policy.rev;
  const disabled = !can(useSession(), "pricing.manage") || rev === undefined;
  const drafts = useSettingDrafts<Key>({
    scope: "settings:pricing",
    saved: savedOf(policy),
    check: one,
    writes: {
      updatePricePolicy: (values, { key, reason }) => {
        const input = inputOf(values, rev ?? 0);
        if (input === null) throw new Error(t("pricePolicy.invalid"));
        return unwrapChange(
          adminApi.PUT("/api/admin/v1/pricing/policy", {
            params: { header: { "Idempotency-Key": key } },
            body: { ...input, reason },
          }),
        );
      },
    },
  });
  const row = (setting: Key, unit: string, decimals: number, min: number, max: number) => (
    <NumberSetting
      drafts={drafts}
      setting={setting}
      unit={unit}
      decimals={decimals}
      min={min}
      max={max}
      disabled={disabled}
    />
  );
  return (
    <PageScope.Provider value="platform">
      <SettingsCard scope="platform" title={t("pricePolicy.floor")}>
        {row("pricing.floor", t("pricePolicy.times"), 2, 1, 10)}
      </SettingsCard>
      <SettingsCard scope="platform" title={t("pricePolicy.pace")}>
        {row("pricing.change", "%", 0, 0, 1000)}
        {row("pricing.up", "%", 0, 0, 1000)}
      </SettingsCard>
      <SettingsCard scope="platform" title={t("pricePolicy.byok")}>
        {row("pricing.byok", "%", 0, 0, 100)}
      </SettingsCard>
      <SettingsSubmit drafts={drafts} />
    </PageScope.Provider>
  );
}
