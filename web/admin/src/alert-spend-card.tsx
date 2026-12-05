import { useTranslation } from "react-i18next";
import { PresetCard } from "./setting-preset-card";
import { NumberSetting, SwitchSetting } from "./setting-rows";
import type { SettingDrafts } from "./settings-drafts";

export type SpendKey =
  | "alerts.spendOn"
  | "alerts.spendNotify"
  | "alerts.spendWindow"
  | "alerts.spendBaseline"
  | "alerts.spendRatio"
  | "alerts.spendMin"
  | "alerts.spendRegion"
  | "alerts.spendModel";

// The spend detection's card: its switches, and its numbers by level. The levels have no 推荐: the API gives no default
// for them. The floor is an amount of money, so it is a row of its own that no level sets; the sentence reads it.
export function SpendCard({ drafts }: { drafts: SettingDrafts<SpendKey> }) {
  const { t } = useTranslation();
  const on = drafts.value("alerts.spendOn") === true;
  const floor = String(drafts.value("alerts.spendMin"));
  return (
    <PresetCard
      id="spendDetection"
      drafts={drafts}
      scope="platform"
      title={t("alertConfig.spend")}
      defaults={{}}
      dimmed={!on}
      params={{ floor: drafts.accepts("alerts.spendMin", floor) ? `${floor} ${t("unit.credits")}` : "—" }}
      top={
        <>
          <SwitchSetting drafts={drafts} setting="alerts.spendOn" />
          <SwitchSetting drafts={drafts} setting="alerts.spendNotify" disabled={!on} />
        </>
      }
    >
      <NumberSetting drafts={drafts} setting="alerts.spendWindow" unit={t("unit.minute")} />
      <NumberSetting drafts={drafts} setting="alerts.spendBaseline" unit={t("unit.hour")} />
      <NumberSetting drafts={drafts} setting="alerts.spendRatio" unit={t("unit.ratio")} decimals={1} />
      <NumberSetting drafts={drafts} setting="alerts.spendMin" unit={t("unit.credits")} />
      <NumberSetting drafts={drafts} setting="alerts.spendRegion" unit={t("unit.times")} />
      <NumberSetting drafts={drafts} setting="alerts.spendModel" unit={t("unit.times")} />
    </PresetCard>
  );
}
