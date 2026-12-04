import { SegmentedControl } from "@axiom/ui";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  factsOf,
  hasSentence,
  type Level,
  levelOf,
  levelValues,
  offeredLevels,
  type PresetId,
  PresetRowsContext,
  presets,
  recommendedOf,
  sameValue,
} from "./setting-presets";
import s from "./setting-presets.module.css";
import { type Scope, SettingsCard } from "./setting-rows";
import type { SettingDrafts, SettingValue } from "./settings-drafts";
import type { SettingKey } from "./settings-registry";

// PresetCard is a card of a group of settings that are set by a level first (the design's 档位): the levels in a
// segmented control, a sentence that reads the rows' current values back, and the rows themselves folded under 逐项调整.
// A level fills the rows as typing would, so it is a draft to review and submit like any. The rows stand at the level
// they match, or at 自定义 when they match none or when the person chose it; a row that differs from 推荐 then says so.
// `defaults` is what the API says applies where a row is not set: 推荐 is made of it, and a group the API gives no default
// for has no 推荐. `top` is the card's rows that are not part of the group (a switch that turns it on), above its levels.
export function PresetCard<K extends SettingKey>({
  id,
  drafts,
  scope,
  title,
  lede,
  defaults,
  top,
  dimmed = false,
  params,
  children,
}: {
  id: PresetId;
  drafts: SettingDrafts<K>;
  scope: Scope;
  title: string;
  lede?: string;
  defaults: Partial<Record<SettingKey, SettingValue>>;
  top?: ReactNode;
  // The group does not apply now (its switch is off): its levels are shown dimmed and cannot be chosen.
  dimmed?: boolean;
  // What the sentence says that is not one of the group's rows (the floor of a spend alert).
  params?: Record<string, string>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const keys = keysOf<K>(id);
  const values = keys.map((key) => drafts.value(key));
  const recommended = recommendedOf(id, defaults);
  const [custom, setCustom] = useState(false);
  const flashed = keys.some((key) => drafts.flash(key));
  // A row the palette led to is not hidden in the fold.
  const [open, setOpen] = useState(flashed);
  useEffect(() => {
    if (flashed) setOpen(true);
  }, [flashed]);
  const choices = offeredLevels(id, recommended, (key, value) => drafts.accepts(key as K, value));
  const level = levelOf(id, values, recommended, custom, choices);
  const choose = (next: Level) => {
    if (next === "custom") {
      setCustom(true);
      setOpen(true);
      return;
    }
    setCustom(false);
    const filled = levelValues(id, next, recommended) as readonly SettingValue[];
    for (const [at, key] of keys.entries()) drafts.set(key, filled[at] as SettingValue);
  };
  const offered: Level[] = [...choices, "custom"];
  return (
    <SettingsCard scope={scope} title={title} lede={lede} note={t(`presets.level.${level}`)}>
      {top}
      <div className={`${s.group} ${top ? s.ruled : ""}`}>
        <div className={`${s.head} ${dimmed ? s.dim : ""}`} inert={dimmed}>
          <SegmentedControl
            label={title}
            value={level}
            options={offered.map((value) => ({ value, label: t(`presets.level.${value}`) }))}
            onChange={choose}
          />
          {hasSentence(id) ? (
            <p className={s.sentence}>
              <Sentence id={id} drafts={drafts} params={params} />
            </p>
          ) : null}
        </div>
        <Fold id={id} drafts={drafts} recommended={recommended} open={open} onToggle={() => setOpen(!open)}>
          <PresetRowsContext.Provider
            value={{ recommended: recommendedRows(id, recommended), custom: level === "custom" }}
          >
            {children}
          </PresetRowsContext.Provider>
        </Fold>
      </div>
    </SettingsCard>
  );
}

// The group's rows, as the page's own key type: the page holds a drafts of its keys, and the group is among them.
const keysOf = <K extends SettingKey>(id: PresetId) => presets[id].keys as readonly SettingKey[] as readonly K[];

function recommendedRows(id: PresetId, recommended: readonly SettingValue[] | undefined) {
  const rows: Partial<Record<SettingKey, SettingValue>> = {};
  presets[id].keys.forEach((key, at) => {
    const value = recommended?.[at];
    if (value !== undefined) rows[key] = value;
  });
  return rows;
}

// What the rows say now, as a sentence; a row that is empty or refused makes it say so rather than read a value that is
// not one.
function Sentence<K extends SettingKey>({
  id,
  drafts,
  params,
}: {
  id: PresetId;
  drafts: SettingDrafts<K>;
  params?: Record<string, string>;
}) {
  const { t } = useTranslation();
  const keys = keysOf<K>(id);
  const values = keys.map((key) => drafts.value(key));
  const whole = keys.every((key, at) => values[at] !== "" && drafts.accepts(key, values[at] as SettingValue));
  if (!whole) return t("presets.incomplete");
  // The key is the group's own and its names are the group's (setting-presets.ts), which the catalog's types cannot follow
  // through a runtime id.
  const say = t as unknown as (key: string, options: Record<string, string>) => string;
  return say(`presets.${id}.sum`, { ...factsOf(id, values, t), ...params });
}

function Fold<K extends SettingKey>({
  id,
  drafts,
  recommended,
  open,
  onToggle,
  children,
}: {
  id: PresetId;
  drafts: SettingDrafts<K>;
  recommended: readonly SettingValue[] | undefined;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const rows = useId();
  const keys = keysOf<K>(id);
  const changed = keys.filter((key) => drafts.dirty(key)).length;
  const differing = recommended
    ? keys.filter((key, at) => !sameValue(drafts.value(key), recommended[at] as SettingValue)).length
    : 0;
  const summary = changed
    ? t("presets.changed", { count: changed })
    : differing
      ? t("presets.differs", { count: differing })
      : t("presets.items", { count: keys.length });
  return (
    <>
      <button type="button" className={s.more} aria-expanded={open} aria-controls={rows} onClick={onToggle}>
        <span>{t("presets.adjust")}</span>
        <em className={changed ? s.changed : undefined}>{summary}</em>
        <b>{t(open ? "presets.collapse" : "presets.expand")}</b>
      </button>
      <div className={`${s.rows} ${open ? s.open : ""}`}>
        <div id={rows} inert={!open}>
          {children}
        </div>
      </div>
    </>
  );
}
