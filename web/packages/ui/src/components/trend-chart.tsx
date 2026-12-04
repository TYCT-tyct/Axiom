import { type KeyboardEvent, type PointerEvent, useState } from "react";
import { classes } from "../classes";
import s from "./trend-chart.module.css";

// TrendChart is the models pages' chart (mdChart in the design): lines, or areas stacked as totals or as shares of each
// point's total, over equally spaced points. The drawing is stretched to the width; the axes, the legend and the
// read-out are HTML. Pointing (or the arrow keys on the focused plot) reads every series at a point; a screen reader
// gets the same numbers as a table. Series take the category colours in the design's order (purple, cyan, orange,
// magenta, blue); muted is the grey of what is folded together ("other").
export type TrendSeries = { key: string; label: string; values: readonly number[]; muted?: boolean; legend?: string };

const width = 1000;
const height = 200;
const ticks = 4;
type Vars = Record<`--${string}`, string>;

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 2.5 ? 2.5 : lead <= 5 ? 5 : 10) * power;
}

// The values drawn: as given, or each point's running total from the first series up, or that total as a percent.
function drawn(series: readonly TrendSeries[], mode: "lines" | "stack" | "share") {
  const n = series[0]?.values.length ?? 0;
  const sums = Array.from({ length: n }, (_, i) => series.reduce((sum, one) => sum + (one.values[i] ?? 0), 0));
  let below = Array<number>(n).fill(0);
  return series.map((one) => {
    if (mode === "lines") return [...one.values];
    const share = one.values.map((value, i) => (mode === "share" ? (sums[i] ? (value / sums[i]) * 100 : 0) : value));
    below = below.map((sum, i) => sum + (share[i] ?? 0));
    return below;
  });
}

type Mode = "lines" | "stack" | "share";

// geometry places the drawing: the scale's step and top, each point's x and each value's y in the 1000 × 200 box,
// every series' outline, and what a series is at a point (as given on a line, its own band in a stack).
function geometry(series: readonly TrendSeries[], n: number, mode: Mode) {
  const values = drawn(series, mode);
  const step = mode === "share" ? 25 : niceStep((Math.max(1e-9, ...values.flat()) * 1.06) / ticks);
  const top = step * ticks;
  const x = (i: number) => (n <= 1 ? width / 2 : (i / (n - 1)) * width);
  const y = (v: number) => height - (v / top) * height;
  const drawnOf = (i: number) => values[i] ?? [];
  const under = (i: number) => (i ? drawnOf(i - 1) : Array<number>(n).fill(0));
  const path = (v: readonly number[]) =>
    v.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join("");
  const shape = (i: number) => {
    const line = path(drawnOf(i));
    if (mode === "lines") return line;
    const base = under(i);
    return `${line}${base.map((_, k) => `L${x(n - 1 - k).toFixed(1)} ${y(base[n - 1 - k] ?? 0).toFixed(1)}`).join("")}Z`;
  };
  const own = (i: number, at: number) => (drawnOf(i)[at] ?? 0) - (mode === "lines" ? 0 : (under(i)[at] ?? 0));
  return { step, top, y, shape, own, left: (i: number) => `${(x(i) / 10).toFixed(2)}%` };
}

const colour = (one: TrendSeries, i: number) => (one.muted ? s.muted : s[`s${i % 5}`]);

export function TrendChart({
  label,
  series,
  points,
  ticks: xTicks,
  mode = "lines",
  format,
  chartHeight = 200,
}: {
  label: string;
  series: readonly TrendSeries[];
  // Each point's name in full, as the read-out says it.
  points: readonly string[];
  // The points the x axis names, by index.
  ticks: readonly { at: number; label: string }[];
  mode?: Mode;
  format: (value: number) => string;
  chartHeight?: number;
}) {
  const n = points.length;
  const g = geometry(series, n, mode);
  const read = (value: number) => (mode === "share" ? `${Math.round(value)}%` : format(value));
  const { at, handlers } = usePointer(n);
  return (
    <div>
      <Legend series={series} />
      <div className={s.root} style={{ "--h": `${chartHeight}px` } as Vars}>
        <div className={s.yAxis} aria-hidden="true">
          {Array.from({ length: ticks }, (_, k) => (k + 1) * g.step).map((tick) => (
            <span key={tick} className={s.yLabel} style={{ "--y": `${100 - (tick / g.top) * 100}%` } as Vars}>
              {read(tick)}
            </span>
          ))}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a border and a legend for a picture. */}
        <div
          role="group"
          aria-label={label}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard reads the chart point by point from this group.
          tabIndex={0}
          className={s.plot}
          {...handlers}
        >
          <svg className={s.svg} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: ticks + 1 }, (_, k) => (
              <line key={k} className={s.grid} x1="0" x2={width} y1={g.y(k * g.step)} y2={g.y(k * g.step)} />
            ))}
            <g className={s.drawing}>
              {series.map((one, i) => (
                <path
                  key={one.key}
                  className={classes(mode === "lines" ? s.line : s.area, colour(one, i))}
                  d={g.shape(i)}
                />
              ))}
            </g>
          </svg>
          {at === null ? null : (
            <ReadOut
              series={series}
              name={points[at]}
              left={g.left(at)}
              flip={at > n / 2}
              read={(i) => read(g.own(i, at))}
            />
          )}
        </div>
        <div className={s.xAxis} aria-hidden="true">
          {xTicks.map((tick) => (
            <span key={tick.at} className={s.xLabel} style={{ "--x": g.left(tick.at) } as Vars}>
              {tick.label}
            </span>
          ))}
        </div>
      </div>
      <HiddenTable label={label} series={series} points={points} format={format} />
    </div>
  );
}

// usePointer follows the point under the pointer, or the one the arrow keys moved to, over n points.
function usePointer(n: number) {
  const [active, setActive] = useState<number | null>(null);
  const handlers = {
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      setActive(Math.round(((event.clientX - box.left) / box.width) * (n - 1)));
    },
    onPointerLeave: () => setActive(null),
    onBlur: () => setActive(null),
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (move === undefined || !n) return;
      event.preventDefault();
      setActive(Math.min(n - 1, Math.max(0, (active ?? (move > 0 ? -1 : n)) + move)));
    },
  };
  return { at: active === null || !n ? null : Math.min(n - 1, Math.max(0, active)), handlers };
}

function Legend({ series }: { series: readonly TrendSeries[] }) {
  return (
    <ul className={s.legend}>
      {series.map((one, i) => (
        <li key={one.key} className={classes(s.key, colour(one, i))}>
          <i className={s.swatch} aria-hidden="true" />
          <span>{one.label}</span>
          {one.legend ? <b className={s.keyValue}>{one.legend}</b> : null}
        </li>
      ))}
    </ul>
  );
}

// ReadOut is the line under the pointer and every series' value at it, on the side with room.
function ReadOut({
  series,
  name,
  left,
  flip,
  read,
}: {
  series: readonly TrendSeries[];
  name?: string;
  left: string;
  flip: boolean;
  read: (series: number) => string;
}) {
  return (
    <>
      <i className={s.cross} style={{ "--x": left } as Vars} />
      <div className={classes(s.tip, flip && s.tipLeft)} style={{ "--x": left } as Vars} role="status">
        <b>{name}</b>
        {series.map((one, i) => (
          <span key={one.key} className={classes(s.tipRow, colour(one, i))}>
            <i className={s.swatch} aria-hidden="true" />
            <span>{one.label}</span>
            <span className={s.tipValue}>{read(i)}</span>
          </span>
        ))}
      </div>
    </>
  );
}

// HiddenTable gives a screen reader the drawing's numbers: a row for each series, a column for each point.
function HiddenTable({
  label,
  series,
  points,
  format,
}: {
  label: string;
  series: readonly TrendSeries[];
  points: readonly string[];
  format: (value: number) => string;
}) {
  return (
    <table className={s.hidden}>
      <caption>{label}</caption>
      <tbody>
        {series.map((one) => (
          <tr key={one.key}>
            <th scope="row">{one.label}</th>
            {points.map((point, k) => (
              <td key={point} title={point}>
                {`${point} ${format(one.values[k] ?? 0)}`}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
