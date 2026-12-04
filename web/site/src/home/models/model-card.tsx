import { CopyButton, classes, Glyph, Sparkline, useFormat } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { type Entry, firstOf } from "./catalog";
import { type ModelFormat, useModelFormat } from "./format";
import s from "./model-card.module.css";
import { Badges, Mark } from "./parts";
import { modelPath } from "./paths";

// One model as a card (the list's default view): the model's name is the link and covers the card, so the whole card
// opens the model's page while the ID's copy button and the compare tick box stay buttons of their own above it.

export function descriptionOf(entry: Entry, lang: string) {
  return (lang === "zh" ? entry.descriptionZh : entry.description) ?? entry.description ?? entry.descriptionZh;
}

// The week's figure and the last 8 weeks' line, oldest first.
export const weeksOf = (entry: Entry, n = 8) => entry.stats?.weekly_tokens?.slice(-n) ?? [];

export function useMetaLine(entry: Entry, member: boolean) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const money = useFormat();
  const first = firstOf(entry.stats);
  const items = [entry.maker, format.day(entry.released)];
  if (entry.context) items.push(t("modelList.card.context", { size: format.context(entry.context) }));
  items.push(t("modelList.card.input", { price: format.price(entry.input, entry.free) }));
  if (entry.output) items.push(t("modelList.card.output", { price: format.price(entry.output, entry.free) }));
  if (entry.type === "text") items.push(t("modelList.card.first", { time: format.seconds(first?.ms) }));
  if (member && entry.spend) items.push(t("modelList.card.mine", { amount: money.rounded(entry.spend) }));
  return items;
}

export function CompareTick({ entry, on, onToggle }: { entry: Entry; on: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <label
      className={classes(s.tick, on && s.on)}
      data-tip={t(on ? "modelList.card.compareRemove" : "modelList.card.compareAdd")}
    >
      <input
        type="checkbox"
        className={s.input}
        checked={on}
        aria-label={`${t("modelList.card.compareAdd")} ${entry.name}`}
        onChange={onToggle}
      />
      <Glyph name="check" />
    </label>
  );
}

export function Week({ entry, format, compact = false }: { entry: Entry; format: ModelFormat; compact?: boolean }) {
  const { t } = useTranslation();
  const weeks = weeksOf(entry);
  return (
    <span className={s.week}>
      <span className={s.tokens}>
        {t("modelList.card.weekTokens", { tokens: format.tokens(entry.stats?.tokens_week) })}
      </span>
      <span className={s.spark}>
        {compact || weeks.length < 2 ? null : <Sparkline values={weeks} width={48} height={16} />}
        <em>{t("modelList.card.week")}</em>
      </span>
    </span>
  );
}

export function ModelCard({
  entry,
  now,
  member,
  tick,
  phone,
  picked,
  onPick,
}: {
  entry: Entry;
  now: Date;
  member: boolean;
  tick: boolean;
  phone: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const meta = useMetaLine(entry, member);
  const description = descriptionOf(entry, format.lang);
  return (
    <article className={classes(s.card, picked && s.picked)}>
      <div className={s.top}>
        <Mark name={entry.maker} />
        <div className={s.title}>
          <div className={s.name}>
            <a href={modelPath(entry.id)} className={s.link}>
              {entry.name}
            </a>
            <Badges entry={entry} now={now} />
          </div>
          <div className={s.id}>
            <code>{entry.id}</code>
            <span className={s.copy}>
              <CopyButton text={entry.id} label={t("modelList.copyId")} compact />
            </span>
          </div>
        </div>
        <Week entry={entry} format={format} compact={phone} />
        {tick ? <CompareTick entry={entry} on={picked} onToggle={onPick} /> : null}
      </div>
      {description ? <p className={s.description}>{description}</p> : null}
      <p className={s.meta}>
        {meta.map((item, at) => (
          <span key={String(at)}>{item}</span>
        ))}
      </p>
    </article>
  );
}
