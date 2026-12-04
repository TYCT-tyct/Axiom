import type DesktopOverview from "@axiom/boards/AxApp/regions/Overview";
import type PhoneOverview from "@axiom/boards/AxAppPhone/regions/Overview";
import type { useFormat } from "@axiom/ui";
import type { TFunction } from "i18next";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { drawPhoneYear, drawYear, type YearDay, type YearDrawing, type YearMetric, yearTotals } from "./overview-year";

// The year card's state and its props for the Overview slice: which measure and which shape, the tween between the flat
// grid and the towers, and the tooltip of the day under the pointer.

type DesktopProps = Parameters<typeof DesktopOverview>[0];
type Cell = DesktopProps["rows"]["yearCells0"][number];
type Month = DesktopProps["rows"]["yearMonths0"][number];
type Weekday = DesktopProps["rows"]["yearWeekdays0"][number];
type Format = Pick<ReturnType<typeof useFormat>, "money" | "number" | "monthName">;

const DAY_MS = 86_400_000;
const TWEEN_MS = 420;

type Tip = { i: number; x: number; y: number };

// useTween moves a number to its target over TWEEN_MS, easing out.
function useTween(target: number) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const begin = performance.now();
    const start = from.current;
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - begin) / TWEEN_MS);
      const next = start + (target - start) * (1 - (1 - k) ** 3);
      from.current = next;
      setValue(next);
      if (k < 1) {
        frame = requestAnimationFrame(step);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

const weekdayName = (day: number, t: TFunction) =>
  day === 1 ? t("overview.weekday1") : day === 3 ? t("overview.weekday3") : t("overview.weekday5");

// The board's segmented switch: the thumb's place and the pressed button's class.
const segmented = (on: number) => ({ style: `${on};`, cls: (n: number) => (n === on ? "on" : "") });

function tipTextOf(day: YearDay, label: string, currency: string | undefined, format: Format, t: TFunction) {
  return [
    label,
    t("overview.yearTipRequests", { formatted: format.number(day.requests) }),
    currency ? format.money({ amount: day.spend.toString(), currency }) : "",
    day.failed ? t("overview.yearTipFailed") : "",
  ]
    .filter(Boolean)
    .join("  ");
}

function cellRow(cell: YearDrawing["cells"][number]): Cell {
  const faces = cell.faces ?? { left: "", right: "", top: "" };
  return {
    key: String(cell.i),
    kind: "1",
    f0: String(cell.i),
    // the faces' colours reach the polygons through these variables (the manifest's css)
    f1: `--w: ${cell.week}; --yt: ${cell.fill}; --yl: ${cell.sides.left}; --yr: ${cell.sides.right};`,
    f2: cell.flat.x,
    f3: cell.flat.y,
    f4: cell.flat.size,
    f5: cell.flat.size,
    f6: "2",
    f7: `fill: ${cell.fill};`,
    f8: faces.left,
    f9: faces.right,
    f10: "t",
    f11: faces.top,
  };
}

function rowsOf(drawing: YearDrawing | undefined, mixed: number, format: Format, t: TFunction) {
  return {
    yearCells0: (drawing?.cells ?? []).map(cellRow),
    yearMonths0: (drawing?.months ?? []).map(
      (month): Month => ({
        key: `m${month.week}`,
        kind: "0",
        f0: "mo",
        f1: String(month.week),
        f2: month.x,
        f3: month.y,
        f4: format.monthName(month.month),
      }),
    ),
    // the weekday letters fade out as the grid rises
    yearWeekdays0: (mixed < 0.5 ? (drawing?.weekdays ?? []) : []).map(
      (weekday): Weekday => ({
        key: `d${weekday.day}`,
        kind: "0",
        f0: "wd",
        f1: String(weekday.day),
        f2: "0",
        f3: weekday.y,
        f4: weekdayName(weekday.day, t),
      }),
    ),
  };
}

export function useYear(
  days: YearDay[] | undefined,
  start: number,
  currency: string | undefined,
  format: Format,
  utcDay: (value: Date) => string,
  t: TFunction,
  openDay: (dayStartIso: string) => void,
) {
  const [metric, setMetric] = useState<YearMetric>("requests");
  const [towers, setTowers] = useState(false);
  const [tip, setTip] = useState<Tip | undefined>();
  const mixed = useTween(towers ? 1 : 0);
  const now = Date.now();
  const drawing = days && drawYear(days, metric, mixed, start);
  const totals = days && yearTotals(days);

  // the day under the pointer, if it is one that has passed
  const dayAt = (event: MouseEvent<Element>) => {
    const cell = (event.target as Element).closest?.("g[data-i]");
    const i = Number(cell?.getAttribute("data-i"));
    return cell && days?.[i] && start + i * DAY_MS <= now ? i : undefined;
  };
  const hover = (event: MouseEvent<Element>) => {
    const i = dayAt(event);
    const box = event.currentTarget.parentElement?.getBoundingClientRect();
    setTip(
      i === undefined ? undefined : { i, x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) },
    );
  };
  const day = tip && days?.[tip.i];
  const tipText = tip && day ? tipTextOf(day, utcDay(new Date(start + tip.i * DAY_MS)), currency, format, t) : "";

  const metricSwitch = segmented(metric === "requests" ? 0 : 1);
  const shapeSwitch = segmented(towers ? 1 : 0);
  return {
    values: {
      si_yrd: metricSwitch.style,
      s_yrd_0: metricSwitch.cls(0),
      s_yrd_1: metricSwitch.cls(1),
      sf_yrd_0: () => setMetric("requests"),
      sf_yrd_1: () => setMetric("spend"),
      si_yrm: shapeSwitch.style,
      s_yrm_0: shapeSwitch.cls(0),
      s_yrm_1: shapeSwitch.cls(1),
      sf_yrm_0: () => setTowers(false),
      sf_yrm_1: () => setTowers(true),
      yrHv: hover,
      yrOut: () => setTip(undefined),
      yrGo: (event: MouseEvent<Element>) => {
        const i = dayAt(event);
        if (i !== undefined) {
          openDay(new Date(start + i * DAY_MS).toISOString());
        }
      },
      yearTipCls: tipText ? "on" : "",
      yearTipStyle: tip ? `left: ${Math.max(0, tip.x + 14)}px; top: ${tip.y - 40}px;` : "",
      hideYearRequests: metric !== "requests",
      hideYearSpend: metric !== "spend",
      hideYearFaces: !towers && mixed === 0,
    },
    tip: tipText,
    text: yearTexts(drawing?.viewBox, totals, currency, format, t),
    rows: rowsOf(drawing, mixed, format, t),
  };
}

function yearTexts(
  viewBox: string | undefined,
  totals: ReturnType<typeof yearTotals> | undefined,
  currency: string | undefined,
  format: Format,
  t: TFunction,
) {
  return {
    yearViewBox: viewBox ?? "0 0 1000 151.4",
    yearRequests: t("overview.yearRequests", { formatted: format.number(totals?.requests ?? 0) }),
    yearSpend: t("overview.yearSpend", {
      amount: totals && currency ? format.money({ amount: totals.spend.toString(), currency }) : "—",
    }),
  };
}

type PhoneProps = Parameters<typeof PhoneOverview>[0];

// phoneYearOf is the phone board's card: the last 17 weeks, flat, with the requests they hold.
export function phoneYearOf(days: YearDay[] | undefined, start: number, format: Format, t: TFunction) {
  const year = days && drawPhoneYear(days, start);
  return {
    text: { yearRequests: t("overview.yearRequests", { formatted: format.number(year?.requests ?? 0) }) },
    rows: {
      yearCells0: (year?.cells ?? []).map((cell): PhoneProps["rows"]["yearCells0"][number] => ({
        key: String(cell.i),
        kind: "0",
        f0: cell.x,
        f1: cell.y,
        f2: "16",
        f3: "16",
        f4: "3",
        f5: `fill: ${cell.fill};`,
      })),
      yearMonths0: (year?.months ?? []).map((month): PhoneProps["rows"]["yearMonths0"][number] => ({
        key: `m${month.week}`,
        kind: "0",
        f0: month.x,
        f1: "12",
        f2: format.monthName(month.month),
      })),
    },
  };
}
