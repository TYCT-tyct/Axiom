import { BoardNote, BoardSection, BoardTable, MarkedName, MeterBar, SegmentedControl } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { loadingBoard, loadingLines } from "../home/models/loading";
import { fastestRows, type Line, type Measure, type Row } from "./data";
import {
  BoardFrame,
  type Catalog,
  loadCatalog,
  loadLines,
  makerOf,
  modelHref,
  TopList,
  useBoardFormat,
  useLoad,
} from "./page";

const shown = 12;

const loadSpeed = async (signal: AbortSignal) => {
  const [catalog, lines] = await Promise.all([loadCatalog(signal), loadLines(signal)]);
  return { ...catalog, lines };
};

// The 速度排行 page: the paid text models by median output speed or time to first token over the last 7 days, and each
// line's median first token. Speed by test location has no source, so there is no location switch, only a note.
export function Speed() {
  const { t } = useTranslation();
  const query = useLoad(loadSpeed);
  return (
    <BoardFrame
      title={t("modelPages.speed.title")}
      lede={t("modelPages.speed.lede")}
      query={query}
      skeleton={<Body data={{ ...loadingBoard, lines: loadingLines }} />}
    >
      {(data) => <Body data={data} />}
    </BoardFrame>
  );
}

function Body({ data }: { data: Catalog & { lines: Line[] } }) {
  const { t } = useTranslation();
  return (
    <>
      <BoardNote>{t("modelPages.speed.places")}</BoardNote>
      <Fastest data={data} />
      <LineSpeed lines={data.lines} />
    </>
  );
}

function Fastest({ data }: { data: Catalog & { lines: Line[] } }) {
  const { t } = useTranslation();
  const [measure, setMeasure] = useState<Measure>("speed");
  const rows = fastestRows(data.models, data.stats, measure);
  return (
    <BoardSection
      title={t("modelPages.speed.fastest")}
      lede={t(measure === "speed" ? "modelPages.speed.speedLede" : "modelPages.speed.firstLede")}
      controls={
        <SegmentedControl
          label={t("modelPages.speed.fastest")}
          value={measure}
          options={(["speed", "first"] as const).map((value) => ({
            value,
            label: t(`modelPages.speed.measures.${value}`),
          }))}
          onChange={setMeasure}
        />
      }
    >
      <TopList total={rows.length} first={shown} empty={t("modelPages.speed.empty")}>
        {(limit) => <FastTable rows={rows} limit={limit} measure={measure} lines={data.lines} />}
      </TopList>
    </BoardSection>
  );
}

function FastTable({
  rows,
  limit,
  measure,
  lines,
}: {
  rows: readonly Row[];
  limit: number;
  measure: Measure;
  lines: readonly Line[];
}) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const missing = t("modelPages.missing");
  const speed = (row: Row) => row.stats.tokens_per_second_p50;
  const first = (row: Row) => row.stats.first_token_ms_p50;
  const top = Math.max(1e-9, ...rows.map((row) => (measure === "speed" ? speed(row) : first(row)) ?? 0));
  const speedText = (row: Row) => (speed(row) === undefined ? missing : format.speed(speed(row) ?? 0));
  const firstText = (row: Row) => (first(row) === undefined ? missing : format.seconds(first(row) ?? 0));
  return (
    <BoardTable
      label={t("modelPages.speed.fastest")}
      headless
      size="short"
      template={{
        wide: "minmax(0, 180px) minmax(0, 1fr) 104px 104px minmax(0, 140px)",
        tablet: "minmax(0, 160px) minmax(0, 1fr) 104px 104px",
        phone: "minmax(0, 1.5fr) minmax(0, 1fr) auto",
      }}
      columns={[
        { key: "model", head: "" },
        { key: "bar", head: "" },
        { key: "value", head: "", end: true },
        { key: "other", head: "", end: true, hide: "phone" },
        { key: "line", head: "", hide: "tablet" },
      ]}
      rows={rows.slice(0, limit).map((row, i) => ({
        key: row.model.id,
        href: modelHref(row.model.id, "speed"),
        cells: [
          <MarkedName key="n" mark={makerOf(row.model)} name={row.model.name} />,
          // a shorter first token is better, so a slower model's bar is shorter (as the design draws it)
          <MeterBar
            key="b"
            ratio={measure === "speed" ? (speed(row) ?? 0) / top : 1 - ((first(row) ?? 0) / top) * 0.85}
            order={i}
          />,
          measure === "speed" ? speedText(row) : firstText(row),
          measure === "speed" ? t("modelPages.discover.firstToken", { value: firstText(row) }) : speedText(row),
          lines.find((line) => line.id === row.stats.fastest_line)?.name ?? row.stats.fastest_line ?? missing,
        ],
      }))}
    />
  );
}

function LineSpeed({ lines }: { lines: readonly Line[] }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const timed = lines
    .filter((line) => line.first_token_ms_p50 !== undefined)
    .sort((a, b) => (a.first_token_ms_p50 ?? 0) - (b.first_token_ms_p50 ?? 0));
  const top = Math.max(1e-9, ...timed.map((line) => line.first_token_ms_p50 ?? 0));
  const head = t("modelPages.speed.head", { returnObjects: true });
  return (
    <BoardSection title={t("modelPages.speed.lines")} lede={t("modelPages.speed.linesLede")}>
      {timed.length ? (
        <BoardTable
          label={t("modelPages.speed.lines")}
          template={{
            wide: "minmax(0, 1.3fr) minmax(0, 1.6fr) 96px 64px",
            phone: "minmax(0, 1fr) minmax(0, 1fr) 64px",
          }}
          columns={[
            { key: "line", head: head.line },
            { key: "first", head: head.first },
            { key: "speed", head: head.speed, end: true },
            { key: "models", head: head.models, end: true, hide: "phone" },
          ]}
          rows={timed.map((line, i) => ({
            key: line.id,
            cells: [
              <MarkedName key="n" mark={line.name} name={line.name} sub={line.region} />,
              <>
                <MeterBar key="b" ratio={(line.first_token_ms_p50 ?? 0) / top} colour={1} order={i} />
                {format.seconds(line.first_token_ms_p50 ?? 0)}
              </>,
              line.tokens_per_second_p50 === undefined
                ? t("modelPages.missing")
                : Math.round(line.tokens_per_second_p50),
              line.models.length,
            ],
          }))}
        />
      ) : (
        <BoardNote>{t("modelPages.speed.empty")}</BoardNote>
      )}
    </BoardSection>
  );
}
