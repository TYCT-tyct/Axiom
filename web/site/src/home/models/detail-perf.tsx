import type { Schemas } from "@axiom/api";
import { classes, SegmentedControl, shared } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Entry } from "./catalog";
import { colourClass, Legend, ModelChart } from "./chart";
import { type SpeedWindow, useModelSpeed } from "./data";
import s from "./detail-perf.module.css";
import { useModelFormat } from "./format";
import { Box, Controls, Fine, Lede, Pending } from "./parts";

// 性能: one small chart per measure, every line in each, all driven by one set of switches (percentile, window). Speed by
// the place a request came from has no source yet: the switch is shown with「待定」and the charts show every request.

type Percentile = "p50" | "p75" | "p90" | "p99";
type Measure = Schemas["SpeedSeries"]["measure"];

type SpeedLines = { hours: string[]; lines: { key: string; values: (number | undefined)[] }[] };

// speedLines lays one measure's series over the hours any of them has, oldest first: a series per line, or the
// model's one series when no line has its own.
function speedLines(speed: Schemas["ModelSpeed"] | undefined, measure: Measure, p: Percentile): SpeedLines {
  const all = (speed?.series ?? []).filter((one) => one.measure === measure);
  const perLine = all.filter((one) => one.line !== undefined);
  const chosen = perLine.length ? perLine : all;
  const hours = [...new Set(chosen.flatMap((one) => one.points.map((point) => point.hour)))].sort();
  return {
    hours,
    lines: chosen.map((one) => {
      const by = new Map(one.points.map((point) => [point.hour, point[p]]));
      return { key: one.line ?? "", values: hours.map((hour) => by.get(hour)) };
    }),
  };
}

const median = (values: readonly (number | undefined)[]) => {
  const known = values.filter((v): v is number => v !== undefined).sort((a, b) => a - b);
  return known.length ? known[known.length >> 1] : undefined;
};

function PerfControls({
  p,
  window,
  onP,
  onWindow,
}: {
  p: Percentile;
  window: SpeedWindow;
  onP: (p: Percentile) => void;
  onWindow: (window: SpeedWindow) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Controls>
        <SegmentedControl<Percentile>
          label={t("modelList.detail.perf.percentile")}
          value={p}
          options={(["p50", "p75", "p90", "p99"] as const).map((value) => ({ value, label: value.toUpperCase() }))}
          onChange={onP}
        />
        <SegmentedControl<SpeedWindow>
          label={t("modelList.detail.perf.window")}
          value={window}
          options={(["24h", "7d", "30d"] as const).map((value) => ({
            value,
            label: t(`modelList.detail.perf.windows.${value}`),
          }))}
          onChange={onWindow}
        />
        <span className={s.place}>
          {t("modelList.detail.perf.location")}
          <Pending />
        </span>
      </Controls>
      <p className={s.note}>
        {t(`modelList.detail.perf.p.${p}`)}
        {t("modelList.detail.perf.place")} {t("modelList.detail.perf.locationPending")}
      </p>
    </>
  );
}

export function PerfSection({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  const [p, setP] = useState<Percentile>("p50");
  const [window, setWindow] = useState<SpeedWindow>("24h");
  const [off, setOff] = useState<string[]>([]);
  const speed = useModelSpeed(entry.id, window);
  const measures: Measure[] =
    entry.type === "text" ? ["first_token", "tokens_per_second", "reply_500"] : ["generation"];
  const keys = speedLines(speed.data, measures[0] ?? "generation", p).lines.map((line) => line.key);
  // a line can be hidden while another stays shown
  const toggle = (key: string) => {
    if (!off.includes(key) && keys.length - off.length <= 1) return;
    setOff(off.includes(key) ? off.filter((one) => one !== key) : [...off, key]);
  };
  const colourOf = (key: string) => Math.max(0, entry.lines.indexOf(key));
  return (
    <>
      <Lede>{t("modelList.detail.perf.lede")}</Lede>
      <PerfControls p={p} window={window} onP={setP} onWindow={setWindow} />
      {keys.length > 1 ? (
        <Legend
          items={keys.map((key) => ({ key, label: key, colour: colourOf(key), off: off.includes(key) }))}
          onToggle={toggle}
        />
      ) : null}
      {speed.status === "error" ? <Fine>{t("modelList.detail.perf.empty")}</Fine> : null}
      <div className={classes(s.cards, measures.length === 1 && s.one)}>
        {measures.map((measure) => (
          <PerfCard
            key={measure}
            measure={measure}
            lines={speedLines(speed.data, measure, p)}
            off={off}
            colourOf={colourOf}
            version={`${p} ${window} ${off.join(",")}`}
          />
        ))}
      </div>
    </>
  );
}

const titles: Record<Measure, [string, string]> = {
  first_token: ["first", "firstHint"],
  tokens_per_second: ["tps", "tpsHint"],
  reply_500: ["reply", "replyHint"],
  generation: ["generation", "firstHint"],
};

function PerfCard({
  measure,
  lines,
  off,
  colourOf,
  version,
}: {
  measure: Measure;
  lines: SpeedLines;
  off: readonly string[];
  colourOf: (key: string) => number;
  version: string;
}) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const fast = measure === "tokens_per_second";
  const write = (v: number) => (fast ? String(Math.round(v)) : format.seconds(v));
  const shown = lines.lines.filter((line) => !off.includes(line.key));
  const medians = shown
    .map((line) => ({ key: line.key, value: median(line.values) }))
    .filter((one): one is { key: string; value: number } => one.value !== undefined)
    .sort((a, b) => (fast ? b.value - a.value : a.value - b.value));
  const best = medians[0];
  const [title, hint] = titles[measure];
  const n = lines.hours.length;
  const ticks = n
    ? [0, Math.round((n - 1) / 2), n - 1].map((at) => ({ at, text: hourText(lines.hours[at] ?? "", n, format.lang) }))
    : [];
  return (
    <Box tight>
      <div className={s.head}>
        <b>{t(`modelList.detail.perf.${title}` as "modelList.detail.perf.first")}</b>
        <em>{t(`modelList.detail.perf.${hint}` as "modelList.detail.perf.firstHint")}</em>
      </div>
      <div className={s.best}>
        <b className={shared.bigNumber}>
          {best ? write(best.value) : "—"}
          {best && fast ? <small> {t("modelList.detail.perf.perSecond")}</small> : null}
        </b>
        {best && medians.length > 1 && best.key ? (
          <span>
            <i className={colourClass(colourOf(best.key))} />
            {t(fast ? "modelList.detail.perf.fastest" : "modelList.detail.perf.shortest", { line: best.key })}
          </span>
        ) : null}
      </div>
      {n === 0 ? (
        <p className={s.empty}>{t("modelList.detail.perf.empty")}</p>
      ) : (
        <ModelChart
          label={t(`modelList.detail.perf.${title}` as "modelList.detail.perf.first")}
          version={version}
          height={132}
          series={shown.map((line) => ({
            key: line.key,
            label: line.key || t("modelList.detail.perf.all"),
            colour: colourOf(line.key),
            values: line.values,
          }))}
          slots={lines.hours.map((hour) => hourText(hour, 0, format.lang))}
          ticks={ticks}
          axis={write}
          value={(v) => (fast ? `${Math.round(v)} ${t("modelList.detail.perf.perSecond")}` : format.seconds(v))}
        />
      )}
    </Box>
  );
}

// An hour on the axis: its time in a day's window, its day in a longer one; in full for the read-out.
function hourText(hour: string, n: number, lang: string) {
  const at = new Date(hour);
  const locale = lang === "zh" ? "zh-CN" : "en-US";
  if (n > 0 && n <= 25)
    return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  if (n > 0) return new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric" }).format(at);
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}
