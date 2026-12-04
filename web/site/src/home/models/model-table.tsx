import { CopyButton, classes, Sparkline, useFormat } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Entry, firstOf } from "./catalog";
import { useModelFormat } from "./format";
import { CompareTick, descriptionOf, weeksOf } from "./model-card";
import s from "./model-table.module.css";
import { Badges, Mark } from "./parts";
import { modelPath } from "./paths";

// The list as a table: one aligned row per model, its older versions folded under it. The name is the row's link and
// covers it; the copy buttons, the fold and the compare tick box sit above. The tablet drops the first-token column and
// the description.

type Props = {
  entries: readonly Entry[];
  now: Date;
  member: boolean;
  tick: boolean;
  picked: readonly string[];
  onPick: (entry: Entry) => void;
};

export function ModelTable({ entries, now, member, tick, picked, onPick }: Props) {
  const { t } = useTranslation();
  const shape = classes(s.grid, member && s.member, tick && s.ticks);
  return (
    <div className={s.table}>
      <div className={classes(shape, s.head)} aria-hidden="true">
        <span />
        <span>{t("modelList.table.model")}</span>
        <span className={s.right}>{t("modelList.table.context")}</span>
        <span className={s.right}>{t("modelList.table.input")}</span>
        <span className={s.right}>{t("modelList.table.output")}</span>
        <span className={classes(s.right, s.first)}>{t("modelList.table.first")}</span>
        <span className={s.right}>{t("modelList.table.week")}</span>
        {member ? <span className={s.right}>{t("modelList.table.mine")}</span> : null}
        {tick ? <span className={s.right}>{t("modelList.table.compare")}</span> : null}
      </div>
      {entries.map((entry) => (
        <Row
          key={entry.id}
          entry={entry}
          now={now}
          member={member}
          tick={tick}
          shape={shape}
          picked={picked.includes(entry.id)}
          onPick={() => onPick(entry)}
        />
      ))}
    </div>
  );
}

function Row({
  entry,
  now,
  member,
  tick,
  shape,
  picked,
  onPick,
}: Omit<Props, "entries" | "picked" | "onPick"> & {
  entry: Entry;
  shape: string;
  picked: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const money = useFormat();
  const [open, setOpen] = useState(false);
  const weeks = weeksOf(entry);
  return (
    <>
      <div className={classes(shape, s.row, picked && s.picked)}>
        <Mark name={entry.maker} />
        <div className={s.name}>
          <div className={s.line1}>
            <a href={modelPath(entry.id)} className={s.link}>
              {entry.name}
            </a>
            <Badges entry={entry} now={now} />
            {entry.older.length ? (
              <button type="button" className={s.fold} aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? t("modelList.table.olderHide") : t("modelList.table.older", { count: entry.older.length })}
              </button>
            ) : null}
          </div>
          <div className={s.line2}>
            <code>{entry.id}</code>
            <span className={s.copy}>
              <CopyButton text={entry.id} label={t("modelList.copyId")} compact />
            </span>
            <span className={s.description}>{descriptionOf(entry, format.lang)}</span>
          </div>
        </div>
        <span className={s.right}>{format.context(entry.context)}</span>
        <span className={s.right}>{format.price(entry.input, entry.free)}</span>
        <span className={s.right}>{format.price(entry.output, entry.free)}</span>
        <span className={classes(s.right, s.first)}>{format.seconds(firstOf(entry.stats)?.ms)}</span>
        <span className={classes(s.right, s.week)}>
          {weeks.length > 1 ? <Sparkline values={weeks} width={40} height={16} /> : null}
          <span>{format.tokens(entry.stats?.tokens_week)}</span>
        </span>
        {member ? (
          <span className={classes(s.right, !entry.spend && s.muted)}>
            {entry.spend ? money.rounded(entry.spend) : "—"}
          </span>
        ) : null}
        {tick ? (
          <span className={s.right}>
            <CompareTick entry={entry} on={picked} onToggle={onPick} />
          </span>
        ) : null}
      </div>
      {open ? entry.older.map((older) => <Older key={older.id} entry={older} shape={shape} />) : null}
    </>
  );
}

function Older({ entry, shape }: { entry: Entry; shape: string }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  return (
    <div className={classes(shape, s.older)}>
      <span />
      <div className={s.line2}>
        <a href={modelPath(entry.id)} className={s.olderLink}>
          <code>{entry.id}</code>
        </a>
        <span className={s.copy}>
          <CopyButton text={entry.id} label={t("modelList.copyId")} compact />
        </span>
        <span>{t("modelList.table.released", { day: format.day(entry.released) })}</span>
      </div>
      <span className={s.right}>{format.context(entry.context)}</span>
      <span className={s.right}>{format.price(entry.input, entry.free)}</span>
      <span className={s.right}>{format.price(entry.output, entry.free)}</span>
    </div>
  );
}
