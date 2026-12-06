import { classes, Glyph, shared } from "@axiom/ui";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Entry, features, inputKinds, outputKinds } from "./catalog";
import s from "./filter-panel.module.css";
import { type Filters, type ListGroup, matches, optionCount, ranked, toggled } from "./filters";

// The filter column (the computer's left column, the tablet's drawer, the phone's sheet): groups that fold, tick boxes
// that say how many models each would leave, and three stepped sliders. Every change applies at once.

type Props = { entries: readonly Entry[]; filters: Filters; onChange: (next: Filters) => void; member: boolean };

const openFirst: Record<string, boolean> = { inputs: true, ctx: true, price: true, tps: true };
const shownFirst = 6;

// The groups in the design's order, each with its title, how many of its conditions are chosen, and its body.
function useGroups({ entries, filters, onChange }: Omit<Props, "member">) {
  const { t } = useTranslation();
  const count = entries.filter((entry) => matches(entry, filters)).length;
  const checks = (key: ListGroup, values: readonly string[], label: (value: string) => string, limit?: number) => (
    <Checks group={key} values={values} label={label} limit={limit} {...{ entries, filters, onChange }} />
  );
  const slider = (key: "ctx" | "price" | "tps") => (
    <Slider stop={filters[key]} kind={key} count={count} onMove={(stop) => onChange({ ...filters, [key]: stop })} />
  );
  const makerOf = (author: string) => entries.find((entry) => entry.author === author)?.maker ?? author;
  return [
    [
      "inputs",
      filters.inputs.length,
      checks("inputs", inputKinds, (v) => t(`modelList.input.${v}` as "modelList.input.text")),
    ],
    ["ctx", filters.ctx ? 1 : 0, slider("ctx")],
    ["price", filters.price < 3 ? 1 : 0, slider("price")],
    ["tps", filters.tps ? 1 : 0, slider("tps")],
    [
      "outputs",
      filters.outputs.length,
      checks("outputs", outputKinds, (v) => t(`modelList.output.${v}` as "modelList.output.text")),
    ],
    [
      "features",
      filters.features.length,
      checks("features", features, (v) => t(`modelList.feature.${v}` as "modelList.feature.tools")),
    ],
    [
      "makers",
      filters.makers.length,
      checks(
        "makers",
        ranked(entries, (e) => [e.author]),
        makerOf,
        shownFirst,
      ),
    ],
    [
      "lines",
      filters.lines.length,
      checks(
        "lines",
        ranked(entries, (e) => e.lines),
        (v) => v,
        shownFirst,
      ),
    ],
  ] as const satisfies readonly (readonly [string, number, ReactNode])[];
}

export function FilterPanel({ entries, filters, onChange, member }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(openFirst);
  const groups = useGroups({ entries, filters, onChange });
  return (
    <div className={s.panel}>
      {member ? (
        <button
          type="button"
          role="switch"
          aria-checked={filters.mine}
          className={classes(s.mine, filters.mine && s.on)}
          onClick={() => onChange({ ...filters, mine: !filters.mine })}
        >
          <span>{t("modelList.filter.mine")}</span>
          <i aria-hidden="true" />
        </button>
      ) : null}
      {groups.map(([key, chosen, body]) => (
        <Group
          key={key}
          title={t(`modelList.filter.${key}`)}
          chosen={chosen}
          open={open[key] ?? false}
          onToggle={() => setOpen((was) => ({ ...was, [key]: !was[key] }))}
        >
          {body}
        </Group>
      ))}
    </div>
  );
}

function Group({
  title,
  chosen,
  open,
  onToggle,
  children,
}: {
  title: string;
  chosen: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className={classes(s.group, open && s.open)}>
      <button type="button" className={s.head} aria-expanded={open} onClick={onToggle}>
        <span>{title}</span>
        {chosen ? <em className={shared.count}>{chosen}</em> : null}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="M3 4.5 6 7.5 9 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <div className={s.fold}>
        <div className={s.body} inert={!open}>
          {children}
        </div>
      </div>
    </div>
  );
}

function Checks({
  group,
  values,
  label,
  limit,
  entries,
  filters,
  onChange,
}: {
  group: ListGroup;
  values: readonly string[];
  label: (value: string) => string;
  limit?: number;
  entries: readonly Entry[];
  filters: Filters;
  onChange: (next: Filters) => void;
}) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const chosen: readonly string[] = filters[group];
  // folded, a long list shows its first few and whatever is already chosen
  const shown =
    limit && !more && values.length > limit
      ? values.filter((value, at) => at < limit || chosen.includes(value))
      : values;
  return (
    <>
      {shown.map((value) => {
        const on = chosen.includes(value);
        const n = optionCount(entries, filters, group, value);
        return (
          <label key={value} className={classes(s.check, on && s.on, !n && !on && s.zero)}>
            <input
              type="checkbox"
              className={s.input}
              checked={on}
              onChange={() => onChange(toggled(filters, group, value))}
            />
            <i className={s.box} aria-hidden="true">
              <Glyph name="check" />
            </i>
            <span>{label(value)}</span>
            <em>{n}</em>
          </label>
        );
      })}
      {limit && values.length > limit ? (
        <button type="button" className={s.more} aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? t("modelList.filter.less") : t("modelList.filter.more", { count: values.length })}
        </button>
      ) : null}
    </>
  );
}

// A stepped slider. Context and speed keep what is at least the stop (the filled track is to the right of the thumb);
// price keeps what is at most it (filled to the left).
function Slider({
  kind,
  stop,
  count,
  onMove,
}: {
  kind: "ctx" | "price" | "tps";
  stop: number;
  count: number;
  onMove: (stop: number) => void;
}) {
  const { t } = useTranslation();
  const stops = t(`modelList.filter.${kind}Stops`, { returnObjects: true }) as string[];
  const label = useStopWords()(kind, stop, stops[stop] ?? "");
  return (
    <div
      className={classes(s.slider, kind === "price" ? s.atMost : s.atLeast)}
      style={{ "--p": stop / 3 } as Record<`--${string}`, number>}
    >
      <div className={s.track}>
        <i className={s.rail} />
        <i className={s.fill} />
        <input
          type="range"
          min={0}
          max={3}
          step={1}
          value={stop}
          aria-label={t(`modelList.filter.${kind}Label` as "modelList.filter.ctxLabel")}
          aria-valuetext={label}
          onChange={(event) => onMove(Number(event.target.value))}
        />
      </div>
      <div className={s.stops} aria-hidden="true">
        {stops.map((word, at) => (
          <span
            key={word}
            className={at === stop ? s.on : undefined}
            style={{ "--at": at / 3 } as Record<`--${string}`, number>}
          >
            {word}
          </span>
        ))}
      </div>
      <p className={s.value}>
        <span>{label}</span>
        <em>{t("modelList.filter.count", { count })}</em>
      </p>
    </div>
  );
}

function useStopWords() {
  const { t } = useTranslation();
  return (kind: "ctx" | "price" | "tps", stop: number, word: string) => {
    if (kind === "price") {
      if (stop === 3) return t("modelList.filter.priceAny");
      return stop === 0 ? t("modelList.filter.priceFree") : t("modelList.filter.priceAtMost", { stop: word });
    }
    if (!stop) return t(kind === "ctx" ? "modelList.filter.ctxAny" : "modelList.filter.tpsAny");
    return t(kind === "ctx" ? "modelList.filter.ctxAtLeast" : "modelList.filter.tpsAtLeast", { stop: word });
  };
}
