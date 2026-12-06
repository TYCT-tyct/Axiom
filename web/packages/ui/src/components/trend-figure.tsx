import type { ReactNode } from "react";
import { Sparkline } from "./sparkline";
import s from "./trend-figure.module.css";

// TrendFigure is one figure beside the line of its recent values, with a note under each end: what the line covers, and
// its range (the admin's exchange-rate card). No values draw no line, so a line that is still read takes no room.
export function TrendFigure({
  value,
  values,
  start,
  end,
}: {
  value: ReactNode;
  values: readonly number[];
  start: ReactNode;
  end?: ReactNode;
}) {
  return (
    <>
      <div className={s.figure}>
        <b className={s.value}>{value}</b>
        {values.length > 0 ? <Sparkline values={values} width={200} height={44} /> : null}
      </div>
      <div className={s.foot}>
        <span>{start}</span>
        {end ? <span>{end}</span> : null}
      </div>
    </>
  );
}
