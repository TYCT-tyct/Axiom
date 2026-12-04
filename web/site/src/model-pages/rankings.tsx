import {
  BoardCard,
  BoardNote,
  BoardSection,
  BoardTable,
  Change,
  MarkedName,
  MeterBar,
  SegmentedControl,
  Sparkline,
  TrendChart,
} from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { loadingBoard } from "../home/models/loading";
import { makerSeries, openSeries, type Period, type RankRow, rankRows, type Series } from "./data";
import { BoardFrame, type Catalog, loadCatalog, makerOf, modelHref, TopList, useBoardFormat, useLoad } from "./page";

const shown = 10;
const periods: readonly Period[] = ["today", "week", "month", "growth"];

// The 模型排行 page: the models by tokens handled in a period, each maker's share and open against closed weights over
// the last 12 weeks.
export function Rankings() {
  const { t } = useTranslation();
  const query = useLoad(loadCatalog);
  const format = useBoardFormat();
  const through = query.data ? format.day(query.data.through) : t("modelPages.missing");
  return (
    <BoardFrame
      title={t("modelPages.rank.title")}
      lede={t("modelPages.rank.lede", { day: through })}
      query={query}
      skeleton={body(loadingBoard)}
    >
      {body}
    </BoardFrame>
  );
}

const body = (data: Catalog) => (
  <>
    <UsedMost data={data} />
    <WeekCharts data={data} />
  </>
);

// ChangeTag says how a model's week moved on the week before: new, flat, or the signed percent.
function ChangeTag({ value }: { value?: number }) {
  const { t } = useTranslation();
  if (value === undefined) return <Change kind="new">{t("modelPages.rank.new")}</Change>;
  if (Math.abs(value) < 0.005) return <Change kind="flat">{t("modelPages.rank.flat")}</Change>;
  const text = `${value > 0 ? "+" : "−"}${Math.round(Math.abs(value) * 100)}%`;
  return <Change kind={value > 0 ? "up" : "down"}>{text}</Change>;
}

function UsedMost({ data }: { data: Catalog }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>("week");
  const rows = rankRows(data.models, data.stats, period);
  return (
    <BoardSection
      title={t("modelPages.rank.used")}
      lede={t("modelPages.rank.usedLede")}
      controls={
        <SegmentedControl
          label={t("modelPages.rank.used")}
          value={period}
          options={periods.map((value) => ({ value, label: t(`modelPages.rank.periods.${value}`) }))}
          onChange={setPeriod}
        />
      }
    >
      <TopList total={rows.length} first={shown} empty={t("modelPages.rank.empty")}>
        {(limit) => <RankTable rows={rows.slice(0, limit)} period={period} top={rows[0]?.value ?? 1} />}
      </TopList>
    </BoardSection>
  );
}

function RankTable({ rows, period, top }: { rows: readonly RankRow[]; period: Period; top: number }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const head = t("modelPages.rank.head", { returnObjects: true });
  const max = Math.max(top, ...rows.map((row) => row.value));
  return (
    <BoardTable
      label={t("modelPages.rank.used")}
      size="tall"
      template={{
        wide: "24px minmax(0, 1.4fr) minmax(0, 1.3fr) 88px 64px 64px 56px",
        tablet: "24px minmax(0, 1.4fr) minmax(0, 1fr) 80px 56px 56px",
        phone: "20px minmax(0, 1fr) auto 48px",
      }}
      columns={[
        { key: "rank", head: head.rank, end: true },
        { key: "model", head: head.model },
        { key: "bar", head: "", hide: "phone" },
        { key: "value", head: t(`modelPages.rank.periods.${period === "growth" ? "week" : period}`), end: true },
        { key: "share", head: head.share, end: true, hide: "phone" },
        { key: "change", head: head.change, end: true },
        { key: "weeks", head: head.weeks, end: true, hide: "tablet" },
      ]}
      rows={rows.map((row, i) => ({
        key: row.model.id,
        href: modelHref(row.model.id, "rank"),
        cells: [
          i + 1,
          <MarkedName key="n" mark={makerOf(row.model)} name={row.model.name} sub={makerOf(row.model)} />,
          <MeterBar key="b" ratio={row.value / max} order={i} />,
          format.tokens(row.value),
          row.stats.share === undefined ? t("modelPages.missing") : format.share(row.stats.share),
          <ChangeTag key="c" value={row.stats.week_change} />,
          row.stats.weekly_tokens ? (
            <Sparkline key="s" values={row.stats.weekly_tokens.slice(-8)} width={56} height={18} />
          ) : null,
        ],
      }))}
    />
  );
}

// The 12 weeks the charts span, each named by its first and last UTC day, and the axis naming every third.
function useWeeks(through: string) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const end = Date.parse(`${through}T00:00:00Z`);
  const day = (back: number) => format.day(new Date(end - back * 86_400_000).toISOString().slice(0, 10));
  const points = Array.from({ length: 12 }, (_, i) =>
    t("modelPages.rank.week", { from: day((11 - i) * 7 + 6), to: day((11 - i) * 7) }),
  );
  return { points, ticks: [0, 3, 6, 9, 11].map((at) => ({ at, label: day((11 - at) * 7) })) };
}

// legends names each series and gives it its share of the latest week beside its name.
function legends(series: Series[], label: (one: Series) => string, share: (ratio: number) => string) {
  const sum = series.reduce((all, one) => all + (one.values[11] ?? 0), 0);
  return series.map((one) => ({
    ...one,
    label: label(one),
    legend: sum ? share((one.values[11] ?? 0) / sum) : undefined,
    muted: one.key === "other",
  }));
}

function WeekCharts({ data }: { data: Catalog }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const [mode, setMode] = useState<"pct" | "abs">("pct");
  const weeks = useWeeks(data.through);
  const makers = makerSeries(data.models, data.stats);
  const open = openSeries(data.models, data.stats);
  const named = (series: Series[], label: (one: Series) => string) => legends(series, label, format.share);
  return (
    <>
      <BoardSection
        title={t("modelPages.rank.makers")}
        lede={t("modelPages.rank.makersLede")}
        controls={
          <SegmentedControl
            label={t("modelPages.rank.makers")}
            value={mode}
            options={(["pct", "abs"] as const).map((value) => ({ value, label: t(`modelPages.rank.shares.${value}`) }))}
            onChange={setMode}
          />
        }
      >
        <BoardCard>
          {makers.length ? (
            <TrendChart
              label={t("modelPages.rank.makers")}
              series={named(makers, (one) => (one.key === "other" ? t("modelPages.rank.other") : one.label))}
              points={weeks.points}
              ticks={weeks.ticks}
              mode={mode === "pct" ? "share" : "stack"}
              format={format.tokens}
              chartHeight={220}
            />
          ) : (
            <BoardNote>{t("modelPages.rank.chartEmpty")}</BoardNote>
          )}
        </BoardCard>
      </BoardSection>
      <BoardSection title={t("modelPages.rank.open")} lede={t("modelPages.rank.openLede")}>
        <BoardCard>
          {open.length ? (
            <TrendChart
              label={t("modelPages.rank.open")}
              series={named(open, (one) => t(`modelPages.rank.openNames.${one.key as "open" | "closed"}`))}
              points={weeks.points}
              ticks={weeks.ticks}
              mode="share"
              format={format.tokens}
              chartHeight={160}
            />
          ) : (
            <BoardNote>{t("modelPages.rank.openEmpty")}</BoardNote>
          )}
        </BoardCard>
      </BoardSection>
    </>
  );
}
