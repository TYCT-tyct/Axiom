import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { classes } from "../classes";
import { type Money, scaleAmount, useFormat } from "../format";
import s from "./chart.module.css";

// The charts of the usage pages, drawn in SVG: stacked bars and lines over time. The shapes are stretched to the width
// (preserveAspectRatio none) so they stay one drawing at any width; every word (axis ticks, the tooltip, the legend)
// is HTML beside them, so it stays sharp and a user's fonts and language apply.
// A series takes the next category colour (--c0…--c4) unless it names one: the data colour in its three steps (the
// admin's charts, one hue split into deeper and lighter), red for failures, grey for what is set aside.
type Series = { key: string; label: string; colour?: "data" | "data2" | "data3" | "bad" | "muted" };
// One time slot: its values by series key. A key it lacks is 0 in a bar chart and a gap in a line chart; a negative or non-finite value is drawn as 0, since a
// usage chart has no such value and the scale must stay finite.
// A money value is the exact amount text the API gave and is shown as it is; a number is for counts, or money already in
// whole units. Either way the drawing uses an approximate number, never the text shown.
type Value = number | Money;
type Point = { at: Date; values: Readonly<Record<string, Value>> };
// What a value counts: whole things (requests, tokens), or money in a currency, shown through format.ts.
type Unit = "count" | { currency: string };
// How coarse the slots are, which sets how the axis names them.
type Step = "hour" | "day";

type ChartProps = {
  label: string;
  // Said over the plot when there are no points.
  empty: string;
  series: readonly Series[];
  points: readonly Point[];
  unit: Unit;
  step: Step;
  // The zone the slots are named in; the viewer's own when absent.
  timeZone?: string;
  // The slot that is now (today, this hour): its bars drawn a step deeper and its axis name set in the text colour.
  current?: number;
  // Name the baseline 0 on the axis too, as the admin's charts do.
  zero?: boolean;
  // false leaves the legend to the card's head (ChartLegend), as the admin's monitor draws it.
  legend?: false;
};

const plotHeight = 190;
const plotWidth = 1000;
const ticks = 3;
const maxLabels = 6;
const maxValue = 1e15;
const colours = 5;
const maxBar = 64;

type Vars = Record<`--${string}`, number>;

const clean = (input: Value | undefined) => {
  const value = typeof input === "object" ? Number(input.amount) / 10 ** 9 : input;
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.min(value, maxValue) : 0;
};
const colour = (one: Series, order: number) => (one.colour ? s[one.colour] : s[`s${order % colours}`]);

// niceStep rounds a step up to 1, 2, 5 times a power of ten, so the gridlines fall on round numbers.
function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}

// The scale: `ticks` gridlines at round steps, the top one at or above the largest value. Nothing to draw, or a count of
// less than three, still gets a step of one, so the axis never reads 0.5 requests or a flat line at zero.
function scaleOf(max: number, unit: Unit) {
  const raw = max > 0 ? niceStep(max / ticks) : 1;
  const step = unit === "count" ? Math.max(raw, 1) : raw;
  return { step, top: step * ticks };
}

// The words of a chart, in the page's language and time zone: a value as a count or as money, a slot named in full for
// the tooltip and the table, and short for the axis.
function useChartWords(unit: Unit, step: Step, timeZone?: string, gaps = false) {
  const format = useFormat(timeZone);
  const amount = (value: number) =>
    unit === "count" ? format.number(value) : format.money({ amount: scaleAmount(value), currency: unit.currency });
  return {
    amount,
    // What a value reads as: exact for an amount, the scale's own digits for a number, a dash for a gap in a line.
    value: (input: Value | undefined) =>
      typeof input === "object" ? format.money(input) : input === undefined && gaps ? "—" : amount(clean(input)),
    slot: (at: Date) => (step === "hour" ? format.dateTimeMinute(at) : format.dayFull(at)),
    tick: (at: Date) => (step === "hour" ? format.hour(at) : format.day(at)),
  };
}
type Words = ReturnType<typeof useChartWords>;

// How the plot's moves are made from the keys: Left and Right step one slot (the first press lands on an end), Home and
// End jump, Esc clears.
function moveActive(key: string, active: number | null, n: number) {
  const to: Record<string, number> = {
    ArrowRight: Math.min((active ?? -1) + 1, n - 1),
    ArrowLeft: Math.max((active ?? n) - 1, 0),
    Home: 0,
    End: n - 1,
  };
  return n > 0 ? to[key] : undefined;
}

// Bars stack in series order from the bottom, each slot's bar at most maxBar units wide so one point is a bar, not a wall.
function Bars({
  series,
  points,
  top,
  current,
}: {
  series: readonly Series[];
  points: readonly Point[];
  top: number;
  current?: number;
}) {
  const slot = plotWidth / points.length;
  const width = Math.min(slot * 0.62, maxBar);
  return (
    <g>
      {points.map((point, at) => {
        let floor = plotHeight;
        return series.map((one, order) => {
          const height = (Math.min(clean(point.values[one.key]), top) / top) * plotHeight;
          floor -= height;
          return height > 0 ? (
            <rect
              key={`${point.at.getTime()}-${one.key}`}
              className={classes(s.bar, colour(one, order), at === current && s.now)}
              x={slot * at + (slot - width) / 2}
              y={floor}
              width={width}
              height={height}
              rx="2"
            />
          ) : null;
        });
      })}
    </g>
  );
}

// The runs of slots a series has a value in, as slot numbers: a slot without one is a gap that ends the run, so a line
// never drops to a zero nobody measured.
function segments(points: readonly Point[], key: string) {
  const runs: number[][] = [];
  let open = false;
  for (const [index, point] of points.entries()) {
    if (point.values[key] === undefined) {
      open = false;
    } else if (open) {
      runs[runs.length - 1]?.push(index);
    } else {
      runs.push([index]);
      open = true;
    }
  }
  return runs;
}

// A line per series through the slots' middles, broken at a slot with no value; one point is a dot (a zero-length round-capped segment keeps its size
// when the drawing is stretched, which a circle would not). The active slot gets a dot on every line.
function Lines({
  series,
  points,
  top,
  active,
}: {
  series: readonly Series[];
  points: readonly Point[];
  top: number;
  active: number | null;
}) {
  const slot = plotWidth / points.length;
  return (
    <g>
      {series.map((one, order) => {
        const at = (index: number) =>
          `${slot * (index + 0.5)},${plotHeight - (Math.min(clean(points[index]?.values[one.key]), top) / top) * plotHeight}`;
        const path = segments(points, one.key)
          .map((run) => (run.length === 1 ? `M${at(run[0] as number)}h0` : `M${run.map(at).join("L")}`))
          .join(" ");
        return (
          <g key={one.key} className={colour(one, order)}>
            <path className={s.line} d={path} />
            {active === null || points[active]?.values[one.key] === undefined ? null : (
              <path className={s.dot} d={`M${at(active)}h0`} />
            )}
          </g>
        );
      })}
    </g>
  );
}

function Tip({ point, x, series, words }: { point: Point; x: number; series: readonly Series[]; words: Words }) {
  return (
    <div className={s.tip} aria-hidden="true" style={{ "--x": x } as Vars}>
      <b>{words.slot(point.at)}</b>
      {series.map((one, order) => (
        <span key={one.key}>
          <i className={colour(one, order)} />
          {one.label}
          <b>{words.value(point.values[one.key])}</b>
        </span>
      ))}
    </div>
  );
}

// The same numbers as the plot, for a screen reader: a table, drawn nowhere.
function ChartTable({
  label,
  series,
  points,
  words,
}: Pick<ChartProps, "label" | "series" | "points"> & { words: Words }) {
  const { t } = useTranslation("common");
  return (
    <table className={s.sr}>
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">{t("chart.time")}</th>
          <SeriesHeads series={series} />
        </tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.at.getTime()}>
            <th scope="row">{words.slot(point.at)}</th>
            {series.map((one) => (
              <td key={one.key}>{words.value(point.values[one.key])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// useActiveSlot is which slot a pointer or a key has made active, and the handlers that move it: Left and Right step one
// slot (the first press lands on an end), Home and End jump, Esc clears. Focus from the keyboard starts on the first slot;
// a click's focus does not, since the pointer chooses.
function useActiveSlot(n: number) {
  const [active, setActive] = useState<number | null>(null);
  const byPointer = useRef(false);
  const handlers = {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const to = moveActive(event.key, active, n);
      if (to !== undefined) {
        event.preventDefault();
        setActive(to);
      } else if (event.key === "Escape" && active !== null) {
        event.preventDefault();
        setActive(null);
      }
    },
    onPointerDown: () => {
      byPointer.current = true;
    },
    onFocus: () => {
      if (!byPointer.current && active === null && n > 0) {
        setActive(0);
      }
      byPointer.current = false;
    },
    onBlur: () => setActive(null),
    onPointerLeave: () => setActive(null),
  };
  return { active, setActive, handlers };
}

// The focusable plot. The active slot's tooltip shows over it and a live region says it, so a screen reader hears each
// point as the keys move through them.
function Plot({
  label,
  empty,
  series,
  points,
  words,
  scale,
  children,
  zero,
}: Pick<ChartProps, "label" | "empty" | "series" | "points" | "zero"> & {
  words: Words;
  scale: { step: number; top: number };
  children: (active: number | null) => ReactNode;
}) {
  const n = points.length;
  const { active, setActive, handlers } = useActiveSlot(n);
  const slot = plotWidth / Math.max(n, 1);
  const gridlines = Array.from({ length: ticks }, (_, at) => (at + 1) * scale.step);
  const shown = active === null ? undefined : points[active];
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a border and a legend for a group that is a picture. */}
      <div
        role="group"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard reads the chart point by point from this group.
        tabIndex={0}
        className={s.plot}
        {...handlers}
      >
        <div className={s.yax} aria-hidden="true">
          {zero ? <span style={{ "--at": 0 } as Vars}>{words.amount(0)}</span> : null}
          {gridlines.map((value, at) => (
            <span key={value} style={{ "--at": ((at + 1) * 100) / ticks } as Vars}>
              {words.amount(value)}
            </span>
          ))}
        </div>
        <div className={s.canvas}>
          <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none" aria-hidden="true">
            <g className={s.grid}>
              {gridlines.map((value) => {
                const y = plotHeight - (value / scale.top) * plotHeight;
                return <line key={value} x1="0" x2={plotWidth} y1={y} y2={y} />;
              })}
            </g>
            {n === 0 ? null : children(active)}
            {points.map((point, at) => (
              <rect
                key={point.at.getTime()}
                className={classes(s.hit, active === at && s.on)}
                x={slot * at}
                y="0"
                width={slot}
                height={plotHeight}
                onPointerEnter={() => setActive(at)}
              />
            ))}
          </svg>
          {n === 0 ? <p className={s.empty}>{empty}</p> : null}
          {shown !== undefined && active !== null ? (
            <Tip point={shown} x={((active + 0.5) / n) * 100} series={series} words={words} />
          ) : null}
        </div>
      </div>
      <div className={s.sr} role="status" aria-live="polite">
        {shown === undefined
          ? ""
          : `${words.slot(shown.at)}: ${series.map((one) => `${one.label} ${words.value(shown.values[one.key])}`).join(", ")}`}
      </div>
    </>
  );
}

function Chart({ kind, ...props }: ChartProps & { kind: "bar" | "line" }) {
  const { series, points, unit, step, timeZone, current } = props;
  const words = useChartWords(unit, step, timeZone, kind === "line");
  const highest = Math.max(
    0,
    ...points.map((point) => {
      const values = series.map((one) => clean(point.values[one.key]));
      return kind === "bar" ? values.reduce((sum, value) => sum + value, 0) : Math.max(0, ...values);
    }),
  );
  const scale = scaleOf(highest, unit);
  const n = points.length;
  const labelEvery = Math.ceil(n / maxLabels);
  const yWidth = Math.max(...Array.from({ length: ticks }, (_, at) => words.amount((at + 1) * scale.step).length));
  return (
    <figure className={s.root} style={{ "--yw": yWidth } as Vars}>
      <Plot {...props} words={words} scale={scale}>
        {(active) =>
          kind === "bar" ? (
            <Bars series={series} points={points} top={scale.top} current={current} />
          ) : (
            <Lines series={series} points={points} top={scale.top} active={active} />
          )
        }
      </Plot>
      <div className={s.xax} aria-hidden="true">
        {points.map((point, at) =>
          at % labelEvery === 0 || at === current ? (
            <span
              key={point.at.getTime()}
              className={at === current ? s.now : undefined}
              style={{ "--x": ((at + 0.5) / n) * 100 } as Vars}
            >
              {words.tick(point.at)}
            </span>
          ) : null,
        )}
      </div>
      {props.legend === false ? null : <ChartLegend series={series} />}
      <ChartTable label={props.label} series={series} points={points} words={words} />
    </figure>
  );
}

// ChartLegend names a chart's series by their colours, under the plot or, for a chart drawn without its own, in its
// card's head (the admin's adLegend), in the order given.
export function ChartLegend({ series, head = false }: { series: readonly Series[]; head?: boolean }) {
  return (
    <ul className={head ? s.headLegend : s.legend}>
      {series.map((one, order) => (
        <li key={one.key}>
          <i className={colour(one, order)} />
          {one.label}
        </li>
      ))}
    </ul>
  );
}

// BarChart stacks its series in each slot.
// The column heads of a chart's table for a screen reader: one per series.
export function SeriesHeads({ series }: { series: readonly { key: string; label: string }[] }) {
  return series.map((one) => (
    <th key={one.key} scope="col">
      {one.label}
    </th>
  ));
}

export function BarChart(props: ChartProps) {
  return <Chart kind="bar" {...props} />;
}

// LineChart draws each series as its own line.
export function LineChart(props: ChartProps) {
  return <Chart kind="line" {...props} />;
}
