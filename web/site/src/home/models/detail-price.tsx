import { SegmentedControl } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Entry } from "./catalog";
import { ModelChart } from "./chart";
import { usePriceChanges } from "./data";
import { daysBack } from "./days";
import s from "./detail-price.module.css";
import { changeText, missing, monthText, usdText, useModelFormat } from "./format";
import type { DetailData } from "./model-detail";
import { Box, Controls, Fine, Lede, Stats } from "./parts";
import { lastChange, monthly, priceTrend, type TrendKind } from "./price-trend";

// 价格: the vendor's prices, a calculator for a month of use, and the price trend (the list price as a dashed line and,
// for input, what calls paid once cache hits are counted).

function usePriceRows(entry: Entry) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const per = t("modelList.detail.fact.perMtok");
  const rows: [string, string, string][] = [];
  if (entry.type === "text") {
    rows.push([t("modelList.detail.fact.input"), format.price(entry.input, entry.free), per]);
    rows.push([t("modelList.detail.fact.output"), format.price(entry.output, entry.free), per]);
    if (entry.cacheRead)
      rows.push([
        t("modelList.detail.fact.cacheRead"),
        usdText(entry.cacheRead),
        t("modelList.detail.price.cacheReadNote"),
      ]);
    if (entry.cacheWrite)
      rows.push([
        t("modelList.detail.price.cacheWrite"),
        usdText(entry.cacheWrite),
        t("modelList.detail.price.cacheWriteNote"),
      ]);
    if (entry.inputs.includes("image")) {
      rows.push([
        t("modelList.detail.price.image"),
        t("modelList.detail.price.imageValue"),
        t("modelList.detail.price.imageNote"),
      ]);
    }
    return rows;
  }
  const unit = (price: Entry["input"]) =>
    price?.unit === "mtok"
      ? per
      : t("modelList.detail.fact.per", {
          unit: t(`modelList.unit.${price?.unit ?? "use"}` as "modelList.unit.use"),
        });
  if (entry.input) rows.push([t("modelList.detail.fact.input"), usdText(entry.input), unit(entry.input)]);
  if (entry.output) rows.push([t("modelList.detail.fact.output"), usdText(entry.output), unit(entry.output)]);
  return rows;
}

export function PriceSection({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const { entry } = data;
  const rows = usePriceRows(entry);
  const latin = /[A-Za-z]/.test(entry.maker);
  const calc = entry.type === "text" && !entry.free && entry.input && entry.output;
  if (rows.length === 0) return <Lede>{t("modelList.detail.price.none")}</Lede>;
  return (
    <>
      <Lede>{t(latin ? "modelList.detail.price.same" : "modelList.detail.price.sameZh", { maker: entry.maker })}</Lede>
      <div className={calc ? s.grid : undefined}>
        <dl className={s.list}>
          {rows.map(([name, value, note]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
              <dd className={s.note}>{note}</dd>
            </div>
          ))}
        </dl>
        {calc ? <Calculator entry={entry} /> : null}
      </div>
      {calc ? (
        <div className={s.trend}>
          <Trend data={data} />
        </div>
      ) : null}
    </>
  );
}

function Calculator({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  const [values, setValues] = useState({ input: "2", output: "0.5", hit: "30" });
  const read = (text: string) => Math.max(0, Number.parseFloat(text) || 0);
  const month = monthly(
    { input: read(values.input), output: read(values.output), hit: read(values.hit) },
    { input: entry.input?.value ?? 0, output: entry.output?.value ?? 0, cacheRead: entry.cacheRead?.value },
  );
  const field = (key: keyof typeof values, label: string, aria: string, unit: string) => (
    <label key={key} className={s.field}>
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={values[key]}
        aria-label={aria}
        onChange={(event) => setValues({ ...values, [key]: event.target.value })}
      />
      <em>{unit}</em>
    </label>
  );
  const mtok = t("modelList.unit.mtok");
  return (
    <div className={s.calc}>
      <h3>{t("modelList.detail.price.calc")}</h3>
      {field("input", t("modelList.detail.price.dayIn"), t("modelList.detail.price.dayInLabel"), mtok)}
      {field("output", t("modelList.detail.price.dayOut"), t("modelList.detail.price.dayOutLabel"), mtok)}
      {entry.cacheRead
        ? field("hit", t("modelList.detail.price.hit"), t("modelList.detail.price.hitLabel"), "%")
        : null}
      <div className={s.result}>
        <span>{t("modelList.detail.price.monthly")}</span>
        <b aria-live="polite">{monthText(month)}</b>
      </div>
      <p>{t("modelList.detail.price.calcNote")}</p>
    </div>
  );
}

const ranges = { m: 30, q: 90, y: 365 } as const;
type Range = keyof typeof ranges;
type Trend = ReturnType<typeof priceTrend>;

const usd = (value: number) => `$${Number(value.toFixed(value < 1 ? 3 : 2))}`;

function TrendControls({
  kind,
  range,
  onKind,
  onRange,
}: {
  kind: TrendKind;
  range: Range;
  onKind: (kind: TrendKind) => void;
  onRange: (range: Range) => void;
}) {
  const { t } = useTranslation();
  return (
    <Controls>
      <SegmentedControl<TrendKind>
        label={t("modelList.detail.price.kind")}
        value={kind}
        options={[
          { value: "input", label: t("modelList.detail.price.kindIn") },
          { value: "output", label: t("modelList.detail.price.kindOut") },
        ]}
        onChange={onKind}
      />
      <SegmentedControl<Range>
        label={t("modelList.detail.price.rangeLabel")}
        value={range}
        options={(["m", "q", "y"] as const).map((value) => ({
          value,
          label: t(`modelList.detail.price.ranges.${value}`),
        }))}
        onChange={onRange}
      />
    </Controls>
  );
}

function TrendChart({ trend, days, paid, version }: { trend: Trend; days: string[]; paid: boolean; version: string }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  if (!trend.list.some((value) => value !== undefined)) return <Fine>{t("modelList.detail.price.trendEmpty")}</Fine>;
  const last = days.length - 1;
  const ticks = [0, Math.round(last / 3), Math.round((last * 2) / 3), last];
  const list = { key: "list", label: t("modelList.detail.price.list"), colour: "muted" as const, values: trend.list };
  return (
    <ModelChart
      label={t("modelList.detail.price.trend")}
      version={version}
      height={180}
      series={[
        { ...list, dashed: paid },
        ...(paid ? [{ key: "paid", label: t("modelList.detail.price.paid"), colour: 0, values: trend.paid }] : []),
      ]}
      slots={days.map((day) => format.day(day))}
      ticks={ticks.map((at) => ({ at, text: format.day(days[at], true) }))}
      axis={usd}
      marks={trend.marks.map((mark) => ({
        at: mark.at,
        value: mark.value,
        text: t(mark.change < 0 ? "modelList.detail.price.down" : "modelList.detail.price.up", {
          pct: changeText(Math.abs(mark.change)).replace("+", ""),
        }),
      }))}
    />
  );
}

// The figures under the trend: the list price, and for input with cache figures what calls paid on average and how
// much under the list that is, then the day the price last changed.
function TrendFigures({ entry, kind, trend, last }: { entry: Entry; kind: TrendKind; trend: Trend; last?: string }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const paid = kind === "input" && entry.cacheRead && entry.input ? trend.paidAverage : undefined;
  const list = entry.input?.value;
  return (
    <div className={s.trendStats}>
      <Stats
        items={[
          {
            key: "list",
            label: t(kind === "input" ? "modelList.detail.price.in" : "modelList.detail.price.out"),
            value: usdText(kind === "input" ? entry.input : entry.output),
          },
          ...(paid !== undefined && list
            ? [
                { key: "paid", label: t("modelList.detail.price.paid"), value: usd(paid) },
                { key: "saved", label: t("modelList.detail.price.saved"), value: format.pct(1 - paid / list, 0) },
              ]
            : []),
          { key: "last", label: t("modelList.detail.price.last"), value: last ? format.day(last) : missing },
        ]}
      />
    </div>
  );
}

function Trend({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const { entry } = data;
  const changes = usePriceChanges(entry.id).data?.data ?? [];
  const [kind, setKind] = useState<TrendKind>("input");
  const [range, setRange] = useState<Range>("y");
  const through = data.stats.data?.through ?? new Date().toISOString().slice(0, 10);
  const days = daysBack(through, ranges[range]);
  const trend = priceTrend(changes, data.stats.data?.cache ?? [], kind, days);
  const paid = kind === "input" && entry.cacheRead !== undefined && trend.paidAverage !== undefined;
  return (
    <Box>
      <div className={s.trendHead}>
        <div>
          <h3>{t("modelList.detail.price.trend")}</h3>
          <p>
            {paid
              ? t("modelList.detail.price.trendNote", { hit: format.pct(trend.hitAverage, 0) })
              : t("modelList.detail.price.trendList")}
          </p>
        </div>
        <TrendControls kind={kind} range={range} onKind={setKind} onRange={setRange} />
      </div>
      <TrendChart trend={trend} days={days} paid={paid} version={`${kind} ${range}`} />
      <TrendFigures entry={entry} kind={kind} trend={trend} last={lastChange(changes)} />
    </Box>
  );
}
