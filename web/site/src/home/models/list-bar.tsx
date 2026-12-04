import { classes, Glyph, useSelectionBlock } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { type Entry, modelTypes } from "./catalog";
import { type Chip, chipsOf, cleared, type Filters, type Tab, tabCounts, withoutChip } from "./filters";
import s from "./list-bar.module.css";

type Props = { entries: readonly Entry[]; filters: Filters; onChange: (f: Filters) => void };

// The type tabs over the list, each with how many models it would show under the other filters.
export function TypeTabs({ entries, filters, onChange }: Props) {
  const { t } = useTranslation();
  const counts = tabCounts(entries, filters);
  const tabs: Tab[] = ["all", ...modelTypes];
  // the chosen tab's background is one block that slides between the tabs (POLISH.md「换页」), not each tab's own
  const selection = useSelectionBlock(`.${s.on}`);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a border and need a legend for a row of tabs.
    <div className={s.tabs} role="group" aria-label={t("modelList.list.types")} ref={selection}>
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          aria-pressed={filters.tab === tab}
          className={classes(s.tab, filters.tab === tab && s.on)}
          onClick={() => onChange({ ...filters, tab })}
        >
          {t(`modelList.type.${tab}`)}
          <em>{counts[tab]}</em>
        </button>
      ))}
    </div>
  );
}

function useChipLabel(entries: readonly Entry[]) {
  const { t } = useTranslation();
  const stop = (kind: "ctx" | "tps", at: number) =>
    (t(`modelList.filter.${kind}Stops`, { returnObjects: true }) as string[])[at] ?? "";
  return (chip: Chip): string => {
    switch (chip.group) {
      case "inputs":
        return t("modelList.filter.chip.inputs", {
          label: t(`modelList.input.${chip.value}` as "modelList.input.text"),
        });
      case "outputs":
        return t("modelList.filter.chip.outputs", {
          label: t(`modelList.output.${chip.value}` as "modelList.output.text"),
        });
      case "features":
        return t(`modelList.feature.${chip.value}` as "modelList.feature.tools");
      case "makers":
        return entries.find((entry) => entry.author === chip.value)?.maker ?? chip.value;
      case "lines":
        return chip.value;
      case "ctx":
      case "tps":
        return t(`modelList.filter.chip.${chip.group}`, { stop: stop(chip.group, chip.value) });
      case "price":
        return (t("modelList.filter.chip.price", { returnObjects: true }) as string[])[chip.value] ?? "";
      default:
        return t("modelList.filter.chip.mine");
    }
  };
}

// The chosen conditions, each a chip that takes it away, then 清除.
export function FilterChips({ entries, filters, onChange }: Props) {
  const { t } = useTranslation();
  const label = useChipLabel(entries);
  const chips = chipsOf(filters);
  if (chips.length === 0) return null;
  return (
    <div className={s.chips}>
      {chips.map((chip) => {
        const words = label(chip);
        return (
          <button
            key={`${chip.group} ${"value" in chip ? chip.value : ""}`}
            type="button"
            className={s.chip}
            aria-label={t("modelList.filter.remove", { label: words })}
            onClick={() => onChange(withoutChip(filters, chip))}
          >
            <span>{words}</span>
            <Glyph name="close" />
          </button>
        );
      })}
      <button type="button" className={s.clear} onClick={() => onChange(cleared(filters))}>
        {t("modelList.filter.clear")}
      </button>
    </div>
  );
}
