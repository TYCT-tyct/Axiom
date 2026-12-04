import { classes, shared } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { Legend, ModelChart } from "./chart";
import { availabilityFloor } from "./chart-scale";
import { type Cell, daysBack, strip, stripRatio } from "./days";
import s from "./detail-uptime.module.css";
import { useModelFormat } from "./format";
import type { DetailData } from "./model-detail";
import { Box, Fine, Lede, SubHead } from "./parts";

// 可用率: 90 days of availability through Axiom and on each line, a cell a day; the last 30 days through Axiom against
// one line alone; and the incidents of the last 30 days, with the line that took the failed calls over.

function Strip({
  name,
  sub,
  cells,
  ratio,
  main,
}: {
  name: string;
  sub: string;
  cells: readonly Cell[];
  ratio?: number;
  main?: boolean;
}) {
  const { t } = useTranslation();
  const format = useModelFormat();
  return (
    <div className={classes(s.row, main && s.main)}>
      <div className={s.name}>
        <b className={shared.strong14}>{name}</b>
        <span className={shared.sub}>{sub}</span>
      </div>
      <div className={s.figure}>
        <b>{format.pct(ratio, 2)}</b>
        <span className={shared.sub}>{t("modelList.detail.uptime.days")}</span>
      </div>
      <div className={s.cells}>
        {cells.map((cell, at) => {
          const tone = !cell ? s.none : cell.ratio >= 0.999 ? undefined : cell.ratio >= 0.99 ? s.some : s.many;
          const tip = cell
            ? t("modelList.detail.lines.day", { day: format.day(cell.day), value: format.pct(cell.ratio, 2) })
            : undefined;
          return <i key={cell?.day ?? String(at)} className={tone} title={tip ? `${name}，${tip}` : undefined} />;
        })}
      </div>
    </div>
  );
}

type Stats = NonNullable<DetailData["stats"]["data"]>;

export function UptimeSection({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const stats = data.stats.data;
  const lines = data.entry.lines;
  const many = lines.length > 1;
  if (!stats?.availability.some((row) => row.line === undefined)) {
    return <Lede>{t("modelList.detail.uptime.noData")}</Lede>;
  }
  const days = daysBack(stats.through, 90);
  const rows = stats.availability;
  const lineOf = (key: string) => data.lines?.find((line) => line.id === key);
  return (
    <>
      <Lede>{t(many ? "modelList.detail.uptime.lede" : "modelList.detail.uptime.ledeOne")}</Lede>
      {many ? <Versus data={data} stats={stats} /> : null}
      <Box>
        <div className={s.strips}>
          <Strip
            main
            name={t("modelList.detail.uptime.axiom")}
            sub={t(many ? "modelList.detail.uptime.retries" : "modelList.detail.uptime.retry")}
            cells={strip(rows, days)}
            ratio={stripRatio(rows, days)}
          />
          {lines.map((key) => (
            <Strip
              key={key}
              name={lineOf(key)?.name ?? key}
              sub={lineOf(key)?.region ?? ""}
              cells={strip(rows, days, key)}
              ratio={stripRatio(rows, days, key)}
            />
          ))}
          <div className={s.ends}>
            <span>{t("modelList.detail.uptime.ago")}</span>
            <span>{t("modelList.detail.uptime.today")}</span>
          </div>
        </div>
      </Box>
      <Incidents incidents={stats.incidents} nameOf={(key) => lineOf(key)?.name ?? key} />
    </>
  );
}

function Incidents({ incidents, nameOf }: { incidents: Stats["incidents"]; nameOf: (key: string) => string }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  return (
    <>
      <SubHead>{t("modelList.detail.uptime.incidents")}</SubHead>
      {incidents.length === 0 ? (
        <Fine>{t("modelList.detail.uptime.none")}</Fine>
      ) : (
        <ul className={s.incidents}>
          {incidents.map((one) => {
            const words = { line: nameOf(one.line), pct: format.pct(one.failed / one.counted) };
            return (
              <li key={`${one.day} ${one.line}`}>
                <span>{format.day(one.day)}</span>
                <span>
                  {one.rescued_by
                    ? t("modelList.detail.uptime.incident", { ...words, to: nameOf(one.rescued_by) })
                    : t("modelList.detail.uptime.incidentAlone", words)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

const average = (values: readonly (number | undefined)[]) => {
  const some = values.filter((v): v is number => v !== undefined);
  return some.length ? some.reduce((a, b) => a + b, 0) / some.length : undefined;
};

// The last 30 days through Axiom against the first line alone, on an axis that starts a whole percent under the worst
// day so a small dip still shows; the values are drawn as percent points above that floor.
function versusOf(stats: Stats, line: string) {
  const days = daysBack(stats.through, 30);
  const ours = strip(stats.availability, days).map((cell) => cell?.ratio);
  const alone = strip(stats.availability, days, line).map((cell) => cell?.ratio);
  const known = [...ours, ...alone].filter((v): v is number => v !== undefined);
  if (known.length === 0) return undefined;
  const floor = availabilityFloor(known);
  const lift = (values: (number | undefined)[]) => values.map((v) => (v === undefined ? undefined : v * 100 - floor));
  const span = 100 - floor;
  const steps = span <= 1 ? 2 : span;
  const scale = { top: span, ticks: Array.from({ length: steps }, (_, k) => ((k + 1) * span) / steps) };
  return { days, floor, scale, ours: lift(ours), alone: lift(alone), averages: [average(ours), average(alone)] };
}

function Versus({ data, stats }: { data: DetailData; stats: Stats }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const line = data.entry.lines[0] ?? "";
  const versus = versusOf(stats, line);
  if (!versus) return null;
  const axiom = { key: "axiom", label: t("modelList.detail.uptime.axiom"), colour: 1 };
  const alone = {
    key: "alone",
    label: t("modelList.detail.uptime.only", { line: data.lines?.find((one) => one.id === line)?.name ?? line }),
    colour: "muted" as const,
  };
  return (
    <div className={s.versus}>
      <Box>
        <Legend
          items={[
            { ...axiom, figure: format.pct(versus.averages[0], 2) },
            { ...alone, figure: format.pct(versus.averages[1], 2) },
          ]}
        />
        <ModelChart
          label={t("modelList.detail.uptime.chart")}
          height={140}
          series={[
            { ...axiom, values: versus.ours },
            { ...alone, values: versus.alone, dashed: true },
          ]}
          scale={versus.scale}
          slots={versus.days.map((day) => format.day(day))}
          ticks={[0, 10, 20, 29].map((at) => ({
            at,
            text: at === 29 ? t("modelList.detail.uptime.today") : format.day(versus.days[at], true),
          }))}
          axis={(v) => `${Number((versus.floor + v).toFixed(1))}%`}
          value={(v) => `${(versus.floor + v).toFixed(2)}%`}
        />
      </Box>
    </div>
  );
}
