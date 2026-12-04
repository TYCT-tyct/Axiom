import type { Schemas } from "@axiom/api";
import { SegmentedControl, useFormat } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Legend, ModelChart, type Series } from "./chart";
import { daysBack } from "./days";
import { changeText, useModelFormat } from "./format";
import type { DetailData } from "./model-detail";
import { Box, Controls, Fine, Lede, Stats } from "./parts";

// 用量: the week's figures and the last 30 days stacked, by line or by kind of token (input, cache read, cache write,
// output), in
// tokens or requests. A request has no kind, so requests are always split by line.

type By = "line" | "kind";
type Measure = "tokens" | "requests";
const kinds = ["input", "cache_read", "cache_write", "output"] as const;

const kindLabel = { input: "input", cache_read: "cacheRead", cache_write: "cacheWrite", output: "output" } as const;

type Row = Schemas["DailyUsage"];

// What one day's row adds to which series: its requests or tokens to its line, or its tokens to each kind.
function split(row: Row, byKind: boolean, measure: Measure): [string, number][] {
  if (measure === "requests") return [[row.line ?? "", row.requests]];
  if (byKind) return kinds.map((kind) => [kind, row[kind] ?? 0]);
  return [[row.line ?? "", kinds.reduce((sum, kind) => sum + (row[kind] ?? 0), 0)]];
}

export function usageSeries(rows: readonly Row[], days: readonly string[], by: By, measure: Measure) {
  const at = new Map(days.map((day, index) => [day, index]));
  const series = new Map<string, number[]>();
  const byKind = by === "kind" && measure === "tokens";
  for (const row of rows) {
    const index = at.get(row.day);
    if (index === undefined) continue;
    for (const [key, value] of split(row, byKind, measure)) {
      const values = series.get(key) ?? days.map(() => 0);
      values[index] = (values[index] ?? 0) + value;
      series.set(key, values);
    }
  }
  const order = byKind ? [...kinds] : [...series.keys()].sort();
  return order.filter((key) => series.has(key)).map((key) => ({ key, values: series.get(key) ?? [] }));
}

export function UsageSection({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const [by, setBy] = useState<By>("line");
  const [measure, setMeasure] = useState<Measure>("tokens");
  const stats = data.stats.data;
  const days = stats ? daysBack(stats.through, 30) : [];
  const parts = stats ? usageSeries(stats.daily_usage, days, by, measure) : [];
  const total = parts.reduce((sum, one) => sum + one.values.reduce((a, b) => a + b, 0), 0);
  const label = (key: string) =>
    measure === "tokens" && by === "kind"
      ? t(`modelList.detail.usage.${kindLabel[key as (typeof kinds)[number]]}` as const)
      : key || t("modelList.detail.usage.noLine");
  const series: Series[] = parts.map((one, at) => ({
    key: one.key,
    label: label(one.key),
    colour:
      by === "line" || measure === "requests"
        ? Math.max(0, data.entry.lines.indexOf(one.key))
        : ([0, 4, 3, 1][at] ?? at),
    values: one.values,
  }));
  const write = (v: number) => (measure === "tokens" ? format.tokens(v) : format.number(v));
  return (
    <>
      <Lede>{t("modelList.detail.usage.lede")}</Lede>
      <Box>
        <UsageFigures data={data} />
        <UsageControls
          text={data.entry.type === "text"}
          by={by}
          measure={measure}
          onBy={setBy}
          onMeasure={setMeasure}
        />
        {total === 0 ? (
          <Fine>{t("modelList.detail.usage.empty")}</Fine>
        ) : (
          <>
            <Legend
              items={series.map((one, at) => ({
                key: one.key,
                label: one.label,
                colour: one.colour,
                figure: format.pct((parts[at]?.values.reduce((a, b) => a + b, 0) ?? 0) / total, 0),
              }))}
            />
            <ModelChart
              label={t("modelList.detail.usage.chart")}
              version={`${by} ${measure}`}
              stacked
              series={series}
              slots={days.map((day) => format.day(day))}
              ticks={[0, 7, 14, 21, 29].map((at) => ({ at, text: format.day(days[at], true) }))}
              axis={write}
            />
          </>
        )}
      </Box>
    </>
  );
}

// The week's figures: tokens, the change on last week (a model without last week is new), its place and share on the
// site, and, signed in, the account's spend this month.
function UsageFigures({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const money = useFormat();
  const summary = data.entry.stats;
  return (
    <Stats
      items={[
        {
          key: "week",
          label: t("modelList.detail.usage.week"),
          value: `${format.tokens(summary?.tokens_week)} token`,
        },
        {
          key: "change",
          label: t("modelList.detail.usage.change"),
          value:
            summary?.week_change === undefined ? t("modelList.detail.usage.fresh") : changeText(summary.week_change),
        },
        {
          key: "rank",
          label: t("modelList.detail.usage.rank"),
          value: summary?.rank ? t("modelList.detail.usage.rankValue", { rank: summary.rank }) : "—",
        },
        { key: "share", label: t("modelList.detail.usage.share"), value: format.pct(summary?.share) },
        ...(data.member && data.entry.spend
          ? [{ key: "mine", label: t("modelList.detail.usage.mine"), value: money.rounded(data.entry.spend) }]
          : []),
      ]}
    />
  );
}

function UsageControls({
  text,
  by,
  measure,
  onBy,
  onMeasure,
}: {
  text: boolean;
  by: By;
  measure: Measure;
  onBy: (by: By) => void;
  onMeasure: (measure: Measure) => void;
}) {
  const { t } = useTranslation();
  return (
    <Controls>
      {text ? (
        <SegmentedControl<By>
          label={t("modelList.detail.usage.byLabel")}
          value={by}
          options={[
            { value: "line", label: t("modelList.detail.usage.byLine") },
            { value: "kind", label: t("modelList.detail.usage.byKind") },
          ]}
          onChange={onBy}
        />
      ) : null}
      <SegmentedControl<Measure>
        label={t("modelList.detail.usage.measureLabel")}
        value={measure}
        options={[
          { value: "tokens", label: t("modelList.detail.usage.tokens") },
          { value: "requests", label: t("modelList.detail.usage.requests") },
        ]}
        onChange={onMeasure}
      />
    </Controls>
  );
}
