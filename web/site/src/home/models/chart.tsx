import { classes } from "@axiom/ui";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import s from "./chart.module.css";
import { areaPath, linePath, plotHeight, plotWidth, type Scale, scaleOf, slotAt, stack, xAt, yAt } from "./chart-scale";

// The models pages' chart (models_page2.js mdChart): lines or stacked areas drawn in SVG stretched to the plot, every
// word in HTML beside it. A pointer, a finger or the arrow keys pick a slot: a hairline, a dot on each series and one
// read-out; a hidden table carries the same numbers for a screen reader. The data wipes in from the left the first time
// the chart is seen, and again, faster, when a switch redraws it. Series take the console's categorical colours in a
// fixed order (purple, cyan, orange, magenta, blue), each a token that the theme's tide changes with the page.

export type Series = {
  key: string;
  label: string;
  // a place in the categorical order, or the grey of a reference line
  colour: number | "muted";
  values: readonly (number | undefined)[];
  dashed?: boolean;
};

export type ChartProps = {
  label: string;
  series: readonly Series[];
  // each slot's name in full, for the read-out and the table
  slots: readonly string[];
  ticks: readonly { at: number; text: string }[];
  // how an axis value and a read-out value are written
  axis: (value: number) => string;
  value?: (value: number) => string;
  height?: number;
  stacked?: boolean;
  scale?: Scale;
  marks?: readonly { at: number; value: number; text: string }[];
  // what a switch changed, so the data draws in again
  version?: string;
};

type Vars = Record<`--${string}`, string | number>;
const colours = 5;
export const colourClass = (colour: Series["colour"]) => (colour === "muted" ? s.muted : s[`c${colour % colours}`]);

function useSeen() {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (found) => {
        if (found.some((one) => one.isIntersecting)) setSeen(true);
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);
  return { ref, seen };
}

const keyMoves: Record<string, (at: number, n: number) => number> = {
  ArrowRight: (at, n) => Math.min(at + 1, n - 1),
  ArrowLeft: (at) => Math.max(at - 1, 0),
  Home: () => 0,
  End: (_, n) => n - 1,
};

// useSlotPicker is the slot a pointer, a finger or a key has picked: Left and Right step a slot (the first press lands
// on an end), Home and End jump, Esc lets go.
function useSlotPicker(n: number) {
  const [active, setActive] = useState<number | null>(null);
  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(slotAt((event.clientX - box.left) / (box.width || 1), n));
  };
  const handlers = {
    onPointerMove: pick,
    onPointerDown: pick,
    onPointerLeave: (event: PointerEvent<HTMLDivElement>) => event.pointerType === "mouse" && setActive(null),
    onBlur: () => setActive(null),
    onKeyDown: (event: KeyboardEvent) => {
      const move = keyMoves[event.key];
      if (move && n > 0) {
        event.preventDefault();
        setActive(move(active ?? (event.key === "ArrowLeft" ? n : -1), n));
      } else if (event.key === "Escape") setActive(null);
    },
  };
  return { active, handlers };
}

function Paths({
  series,
  drawn,
  top,
  stacked,
  version,
}: {
  series: readonly Series[];
  drawn: readonly (readonly (number | undefined)[])[];
  top: number;
  stacked: boolean;
  version: string;
}) {
  const floor = (at: number) => (drawn[at - 1] as number[] | undefined) ?? drawn[at]?.map(() => 0) ?? [];
  return (
    <svg
      key={version}
      className={s.data}
      viewBox={`0 0 ${plotWidth} ${plotHeight}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {series.map((one, at) =>
        stacked ? (
          <path
            key={one.key}
            className={classes(s.area, colourClass(one.colour))}
            d={areaPath(drawn[at] as number[], floor(at), top)}
          />
        ) : (
          <path
            key={one.key}
            className={classes(s.line, one.dashed && s.dashed, colourClass(one.colour))}
            d={linePath(one.values, top)}
          />
        ),
      )}
    </svg>
  );
}

export function ModelChart(props: ChartProps) {
  const { label, series, slots, ticks, axis, height = 200, stacked = false, marks = [], version = "" } = props;
  const value = props.value ?? axis;
  const n = slots.length;
  const drawn = stacked ? stack(series.map((one) => one.values)) : series.map((one) => one.values);
  const scale = props.scale ?? scaleOf(Math.max(0, ...drawn.flat().map((v) => v ?? 0)));
  const { active, handlers } = useSlotPicker(n);
  const { ref, seen } = useSeen();
  return (
    <figure className={classes(s.chart, seen && s.in)} ref={ref} style={{ "--h": `${height}px` } as Vars}>
      <div className={s.yAxis} aria-hidden="true">
        {scale.ticks.map((tick) => (
          <span key={tick} style={{ "--at": `${100 - (tick / scale.top) * 100}%` } as Vars}>
            {axis(tick)}
          </span>
        ))}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a border around a picture. */}
      <div
        className={s.plot}
        role="group"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keys read the chart slot by slot from here.
        tabIndex={0}
        {...handlers}
      >
        <Grid scale={scale} />
        <Paths series={series} drawn={drawn} top={scale.top} stacked={stacked} version={version} />
        {marks.map((mark) => (
          <Mark
            key={mark.at}
            left={xAt(mark.at, n) / 10}
            top={(yAt(mark.value, scale.top) / plotHeight) * 100}
            text={mark.text}
          />
        ))}
        {active === null ? null : (
          <ReadOut at={active} n={n} slots={slots} series={series} drawn={drawn} top={scale.top} value={value} />
        )}
      </div>
      <div className={s.xAxis} aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick.at} style={{ "--at": `${xAt(tick.at, n) / 10}%` } as Vars}>
            {tick.text}
          </span>
        ))}
      </div>
      <ChartTable label={label} slots={slots} series={series} value={value} />
    </figure>
  );
}

function Grid({ scale }: { scale: Scale }) {
  return (
    <svg className={s.grid} viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none" aria-hidden="true">
      {scale.ticks.map((tick) => {
        const y = yAt(tick, scale.top);
        return <line key={tick} x1="0" x2={plotWidth} y1={y} y2={y} />;
      })}
      <line className={s.base} x1="0" x2={plotWidth} y1={plotHeight} y2={plotHeight} />
    </svg>
  );
}

function Mark({ left, top, text }: { left: number; top: number; text: string }) {
  return (
    <>
      <i className={s.markDot} style={{ "--x": `${left}%`, "--y": `${top}%` } as Vars} />
      <em
        className={classes(s.markText, left > 70 && s.toLeft)}
        style={{ "--x": `${left}%`, "--y": `${top}%` } as Vars}
      >
        {text}
      </em>
    </>
  );
}

function ReadOut({
  at,
  n,
  slots,
  series,
  drawn,
  top,
  value,
}: {
  at: number;
  n: number;
  slots: readonly string[];
  series: readonly Series[];
  drawn: readonly (readonly (number | undefined)[])[];
  top: number;
  value: (v: number) => string;
}) {
  const x = xAt(at, n) / 10;
  return (
    <>
      <i className={s.cross} style={{ "--x": `${x}%` } as Vars} />
      {series.map((one, k) => {
        const v = drawn[k]?.[at];
        return v === undefined ? null : (
          <i
            key={one.key}
            className={classes(s.dot, colourClass(one.colour))}
            style={{ "--x": `${x}%`, "--y": `${(yAt(v, top) / plotHeight) * 100}%` } as Vars}
          />
        );
      })}
      <div className={classes(s.tip, x > 58 && s.toLeft)} style={{ "--x": `${x}%` } as Vars} role="status">
        <b>{slots[at]}</b>
        {series
          .slice()
          .reverse()
          .map((one) => {
            const v = one.values[at];
            return (
              <span key={one.key}>
                <i className={colourClass(one.colour)} />
                <em>{one.label}</em>
                <strong>{v === undefined ? "—" : value(v)}</strong>
              </span>
            );
          })}
      </div>
    </>
  );
}

function ChartTable({
  label,
  slots,
  series,
  value,
}: {
  label: string;
  slots: readonly string[];
  series: readonly Series[];
  value: (v: number) => string;
}) {
  return (
    <table className={s.sr}>
      <caption>{label}</caption>
      <thead>
        <tr>
          <td />
          {series.map((one) => (
            <th key={one.key} scope="col">
              {one.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {slots.map((slot, at) => (
          <tr key={`${slot}-${String(at)}`}>
            <th scope="row">{slot}</th>
            {series.map((one) => {
              const v = one.values[at];
              return <td key={one.key}>{v === undefined ? "—" : value(v)}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// The legend a chart's lines are named in; a pressable one hides or shows a line.
export function Legend({
  items,
  onToggle,
}: {
  items: readonly { key: string; label: string; colour: Series["colour"]; off?: boolean; figure?: string }[];
  onToggle?: (key: string) => void;
}) {
  return (
    <div className={classes(s.legend, !onToggle && s.still)}>
      {items.map((item) =>
        onToggle ? (
          <button
            key={item.key}
            type="button"
            aria-pressed={!item.off}
            className={classes(item.off && s.off)}
            onClick={() => onToggle(item.key)}
          >
            <i className={colourClass(item.colour)} />
            <span>{item.label}</span>
          </button>
        ) : (
          <span key={item.key}>
            <i className={colourClass(item.colour)} />
            <span>{item.label}</span>
            {item.figure ? <b>{item.figure}</b> : null}
          </span>
        ),
      )}
    </div>
  );
}
