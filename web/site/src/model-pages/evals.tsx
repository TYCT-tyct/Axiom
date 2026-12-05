import { BoardSection, BoardStats, BoardTable, MarkedName, MeterBar, Pending, SegmentedControl } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { loadingBoard } from "../home/models/loading";
import { type EvalKey, evalKeys, evalRows, type Row } from "./data";
import { BoardFrame, type Catalog, loadCatalog, makerOf, modelHref, TopList, useBoardFormat, useLoad } from "./page";

const shown = 12;

// The 评测 page. Evaluation scores have no source yet, so no node sends them: the page says so (待定) instead of showing
// demo scores. The price and ability map stays 待定 while scores are missing; the score table appears once a node
// sends scores.
export function Evals() {
  const { t } = useTranslation();
  const query = useLoad(loadCatalog);
  return (
    <BoardFrame
      title={t("modelPages.evals.title")}
      lede={t("modelPages.evals.lede")}
      query={query}
      skeleton={<Scores data={loadingBoard} />}
    >
      {(data) => <Scores data={data} />}
    </BoardFrame>
  );
}

function Scores({ data }: { data: Catalog }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const [key, setKey] = useState<EvalKey>("overall");
  const scored = evalRows(data.models, data.stats, "overall");
  const asOf = scored[0]?.stats.evaluation?.as_of;
  const pending = t("modelPages.pending");
  const rows = evalRows(data.models, data.stats, key);
  return (
    <>
      <BoardStats
        items={[
          { key: "items", label: t("modelPages.evals.items"), value: t("modelPages.evals.itemsValue") },
          {
            key: "models",
            label: t("modelPages.evals.models"),
            value: scored.length ? t("modelPages.evals.modelsValue", { count: scored.length }) : pending,
          },
          { key: "through", label: t("modelPages.evals.through"), value: asOf ? format.day(asOf) : pending },
        ]}
      />
      <BoardSection title={t("modelPages.evals.map")} lede={t("modelPages.evals.mapLede")}>
        <Pending tag={pending}>{t("modelPages.evals.pendingBody")}</Pending>
      </BoardSection>
      <BoardSection
        title={t("modelPages.evals.scores")}
        lede={t("modelPages.evals.scoresLede")}
        controls={
          scored.length ? (
            <SegmentedControl
              label={t("modelPages.evals.scores")}
              value={key}
              options={evalKeys.map((value) => ({ value, label: t(`modelPages.evals.keys.${value}`) }))}
              onChange={setKey}
            />
          ) : null
        }
      >
        {scored.length ? (
          <TopList total={rows.length} first={shown} empty={t("modelPages.missing")}>
            {(limit) => <ScoreTable rows={rows.slice(0, limit)} by={key} />}
          </TopList>
        ) : (
          <Pending tag={pending}>{t("modelPages.evals.pendingBody")}</Pending>
        )}
      </BoardSection>
    </>
  );
}

function ScoreTable({ rows, by }: { rows: readonly Row[]; by: EvalKey }) {
  const { t } = useTranslation();
  const score = (value: number | undefined) => (value === undefined ? t("modelPages.missing") : Math.round(value));
  return (
    <BoardTable
      label={t("modelPages.evals.scores")}
      template={{
        wide: "24px minmax(0, 1.5fr) minmax(0, 1.3fr) repeat(5, 56px)",
        tablet: "24px minmax(0, 1.5fr) minmax(0, 1.3fr) repeat(5, 44px)",
        phone: "20px minmax(0, 1fr) minmax(0, 0.9fr)",
      }}
      columns={[
        { key: "rank", head: "#" },
        { key: "model", head: t("modelPages.rank.head.model") },
        { key: "bar", head: t(`modelPages.evals.keys.${by}`), end: true },
        ...evalKeys.slice(1).map((k) => ({
          key: k,
          head: t(`modelPages.evals.keys.${k}`),
          end: true,
          on: k === by,
          hide: "phone" as const,
        })),
      ]}
      rows={rows.map((row, i) => ({
        key: row.model.id,
        href: modelHref(row.model.id, "evals"),
        cells: [
          i + 1,
          <MarkedName key="n" mark={makerOf(row.model)} name={row.model.name} sub={makerOf(row.model)} />,
          <>
            <MeterBar key="b" ratio={(row.stats.evaluation?.[by] ?? 0) / 100} order={i} />
            {score(row.stats.evaluation?.[by])}
          </>,
          ...evalKeys.slice(1).map((k) => score(row.stats.evaluation?.[k])),
        ],
      }))}
    />
  );
}
