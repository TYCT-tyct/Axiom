import { ApiError } from "@axiom/api";
import { AdminCard, AdminSegment, PresetRecommended } from "@axiom/boards/ds";
import {
  ActionButton,
  ChipField,
  DataState,
  Menu,
  NumberField,
  SecretField,
  SelectBox,
  Switch,
  TextBox,
} from "@axiom/ui";
import type { UseQueryResult } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useId } from "react";
import { useTranslation } from "react-i18next";
import { PresetRowsContext, sameValue } from "./setting-presets";
import { CardIdContext, useCardRegistration } from "./settings-cards";
import { DraftRow, type SettingDrafts, type SettingValue } from "./settings-drafts";
import type { SettingKey } from "./settings-registry";

// The rows a settings page is made of, each one a registered setting's control in its DraftRow: the page says which
// setting and what its control needs (a unit, a bound), and the control reads and writes the setting's draft.

export type Scope = "site" | "platform";

// How far a settings page's changes reach, which its head says once (the design's 设置页在标题旁边写一次): the
// page provides it, and only a card that reaches otherwise says its own.
export const PageScope = createContext<Scope | undefined>(undefined);

export function usePageScope(scope: Scope) {
  const { t } = useTranslation();
  return { label: t(`scope.${scope}`), tip: t(`scope.${scope}PageTip`) };
}

// A card's scope for its top right, or nothing when it is the page's.
export function useCardScope(scope: Scope) {
  const { t } = useTranslation();
  return scope === useContext(PageScope) ? undefined : { label: t(`scope.${scope}`), tip: t(`scope.${scope}Tip`) };
}

// SettingsCard is a card of rows with where its changes reach in the top right, unless that is the page's
// (adCard in admin_set.js).
export function SettingsCard({
  scope,
  title,
  lede,
  actions,
  note,
  items,
  lines,
  preset,
  layout = "rows",
  children,
}: {
  scope: Scope;
  title: string;
  lede?: string;
  actions?: ReactNode;
  // What the side column says of the card when nothing in it is changed: the level a preset stands at.
  note?: string;
  // For a card of rows that are not settings (merchants, providers) or of a table, how many there are, which the side
  // column says in their place as the design does (adRailSync: N 项, N 行).
  items?: number;
  lines?: number;
  // A card of a table is flush, its rows reaching the card's edges.
  preset?: boolean;
  layout?: "rows" | "flush";
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const count =
    lines !== undefined
      ? t("rail.lines", { count: lines })
      : items !== undefined
        ? t("rail.items", { count: items })
        : undefined;
  useCardRegistration({ id, title, note: note ?? count });
  return (
    <CardIdContext.Provider value={id}>
      <AdminCard
        id={id}
        layout={preset ? "preset" : layout}
        title={title}
        lede={lede}
        actions={actions}
        scope={useCardScope(scope)}
      >
        {children}
      </AdminCard>
    </CardIdContext.Provider>
  );
}

// OptionalView is a view a node of the release before may not have: its 404 is the page working without that section,
// which the page then leaves out, and anything else is the view's ordinary states.
export function OptionalView<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (view: T | undefined) => ReactNode;
}) {
  if (query.error instanceof ApiError && query.error.status === 404) return children(undefined);
  return <DataState query={query}>{(view) => children(view)}</DataState>;
}

type Props<K extends SettingKey> = { drafts: SettingDrafts<K>; setting: K; disabled?: boolean };

// What a row of a preset group says under itself once the group stands at 自定义 and the row is not at the group's 推荐:
// what that is, and a button that puts it in the row. Nothing, for a row that has no such line.
function useRecommended<K extends SettingKey>(
  drafts: SettingDrafts<K>,
  setting: K,
  show: (value: SettingValue) => string,
) {
  const { t } = useTranslation();
  const rows = useContext(PresetRowsContext);
  const recommended = rows?.recommended[setting];
  if (!rows?.custom || recommended === undefined || sameValue(recommended, drafts.value(setting))) return undefined;
  return (
    <PresetRecommended
      text={t("presets.recommended", { value: show(recommended) })}
      action={t("presets.useRecommended")}
      onUse={() => drafts.set(setting, recommended)}
    />
  );
}

export function NumberSetting<K extends SettingKey>({
  drafts,
  setting,
  unit,
  prefix,
  decimals,
  min,
  max,
  width,
  disabled,
}: Props<K> & { unit?: string; prefix?: string; decimals?: number; min?: number; max?: number; width?: number }) {
  const show = (value: SettingValue) => [prefix, value, unit].filter(Boolean).join(" ");
  const note = useRecommended(drafts, setting, show);
  return (
    <DraftRow drafts={drafts} setting={setting} note={note}>
      <NumberField
        label={drafts.label(setting)}
        value={drafts.value(setting) as string}
        onChange={(value) => drafts.set(setting, value)}
        unit={unit}
        prefix={prefix}
        decimals={decimals}
        min={min}
        max={max}
        width={width}
        invalid={drafts.invalid(setting)}
        disabled={disabled}
      />
    </DraftRow>
  );
}

export function SwitchSetting<K extends SettingKey>({ drafts, setting, disabled }: Props<K>) {
  const { t } = useTranslation();
  const show = (value: SettingValue) => t(value === true ? "drafts.on" : "drafts.off");
  const note = useRecommended(drafts, setting, show);
  return (
    <DraftRow drafts={drafts} setting={setting} note={note}>
      <Switch
        label={drafts.label(setting)}
        checked={drafts.value(setting) === true}
        disabled={disabled}
        onChange={(on) => drafts.set(setting, on)}
      />
    </DraftRow>
  );
}

export function TextSetting<K extends SettingKey>({
  drafts,
  setting,
  width,
  mono,
  swatch,
  placeholder,
  maxLength,
  disabled,
}: Props<K> & { width?: number; mono?: boolean; swatch?: boolean; placeholder?: string; maxLength?: number }) {
  const value = drafts.value(setting) as string;
  return (
    <DraftRow drafts={drafts} setting={setting}>
      <TextBox
        label={drafts.label(setting)}
        value={value}
        onChange={(next) => drafts.set(setting, next)}
        width={width}
        mono={mono}
        swatch={swatch ? value : undefined}
        placeholder={placeholder}
        maxLength={maxLength}
        invalid={drafts.invalid(setting)}
        disabled={disabled}
      />
    </DraftRow>
  );
}

// A secret is write-only: its value is the new one typed, empty while the saved one is left, and the row says only
// whether one is saved.
export function SecretSetting<K extends SettingKey>({
  drafts,
  setting,
  isSet,
  disabled,
}: Props<K> & { isSet: boolean }) {
  const { t } = useTranslation();
  return (
    <DraftRow drafts={drafts} setting={setting}>
      <SecretField
        label={drafts.label(setting)}
        isSet={isSet}
        value={drafts.value(setting) as string}
        onChange={(next) => drafts.set(setting, next)}
        setLabel={t("drafts.secretSet")}
        unsetLabel={t("drafts.secretUnset")}
        replaceLabel={t("drafts.secretReplace")}
        placeholder={t("drafts.secretNew")}
        disabled={disabled}
      />
    </DraftRow>
  );
}

export function ChoiceSetting<K extends SettingKey, V extends string>({
  drafts,
  setting,
  options,
}: Props<K> & { options: readonly { value: V; label: string }[] }) {
  // A segmented control holds three options on a phone; more are a select.
  const Control = options.length > 3 ? SelectBox : AdminSegment;
  return (
    <DraftRow drafts={drafts} setting={setting}>
      <Control
        label={drafts.label(setting)}
        value={drafts.value(setting) as V}
        options={options}
        onChange={(value) => drafts.set(setting, value)}
      />
    </DraftRow>
  );
}

// A preset picker shows the current choice on its trigger. The menu holds every eligible preset.
export function PickSetting<K extends SettingKey>({
  drafts,
  setting,
  options,
  disabled,
  title,
}: Props<K> & { options: readonly { value: string; label: string }[]; title?: string }) {
  const value = drafts.value(setting);
  return (
    <DraftRow drafts={drafts} setting={setting}>
      <Menu
        label={drafts.label(setting)}
        align="end"
        trigger={(props) => (
          <ActionButton {...props} disabled={disabled} title={title}>
            {options.find((option) => option.value === value)?.label}
          </ActionButton>
        )}
        items={options.map((option) => ({
          label: option.label,
          checked: option.value === value,
          onSelect: () => drafts.set(setting, option.value),
        }))}
      />
    </DraftRow>
  );
}

export function ChipSetting<K extends SettingKey>({
  drafts,
  setting,
  placeholder,
}: Props<K> & { placeholder?: string }) {
  const { t } = useTranslation();
  return (
    <DraftRow drafts={drafts} setting={setting} wrap>
      <ChipField
        label={drafts.label(setting)}
        values={drafts.value(setting) as readonly string[]}
        onChange={(values) => drafts.set(setting, values)}
        removeLabel={(value) => t("drafts.remove", { value })}
        placeholder={placeholder}
        mono
      />
    </DraftRow>
  );
}
