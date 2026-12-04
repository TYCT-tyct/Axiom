import {
  BoardEmpty,
  BoardNote,
  BoardTable,
  Button,
  FilterCheck,
  FilterGroup,
  Loading,
  MarkedName,
  TextBox,
  Uptime,
} from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { loadingLines } from "../home/models/loading";
import { filterLines, type Line, type LineFilter, lineCounts, noLineFilter } from "./data";
import { BoardFrame, loadLines, useBoardFormat, useLoad } from "./page";

// A day whose counted attempts failed more than this shows as a bad day in the seven cells.
const badDay = 0.01;

// The 线路 page: every line the site's models run on, its data policy and its last 7 days; a line opens the models
// list showing only the models it serves.
export function Lines() {
  const { t } = useTranslation();
  const query = useLoad(loadLines);
  const [filter, setFilter] = useState<LineFilter>(noLineFilter);
  const all = query.data ?? [];
  const shown = filterLines(all, filter);
  // the counts of the filters are the lines', so until they are read the filters are drawn as a skeleton, not as zeros
  const filters = (
    <Loading
      pending={query.status === "pending"}
      skeleton={<LineFilters lines={loadingLines} filter={noLineFilter} onChange={() => {}} />}
    >
      {() => <LineFilters lines={all} filter={filter} onChange={setFilter} />}
    </Loading>
  );
  return (
    <BoardFrame
      title={t("modelPages.line.title")}
      lede={t(shown.length === all.length ? "modelPages.line.lede" : "modelPages.line.found", { count: shown.length })}
      actions={
        <TextBox
          label={t("modelPages.line.searchLabel")}
          placeholder={t("modelPages.line.search")}
          value={filter.q}
          onChange={(q) => setFilter({ ...filter, q })}
          width={320}
        />
      }
      side={filters}
      nearSide={filters}
      query={query}
      skeleton={
        <>
          <BoardNote>{t("modelPages.line.note")}</BoardNote>
          <LineTable lines={loadingLines} />
        </>
      }
    >
      {() => (
        <>
          <BoardNote>{t("modelPages.line.note")}</BoardNote>
          {shown.length ? (
            <LineTable lines={shown} />
          ) : (
            <BoardEmpty
              text={t(all.length ? "modelPages.line.empty" : "modelPages.line.none")}
              actions={
                all.length ? (
                  <Button type="button" onClick={() => setFilter(noLineFilter)}>
                    {t("modelPages.clear")}
                  </Button>
                ) : null
              }
            />
          )}
        </>
      )}
    </BoardFrame>
  );
}

function LineFilters({
  lines,
  filter,
  onChange,
}: {
  lines: readonly Line[];
  filter: LineFilter;
  onChange: (filter: LineFilter) => void;
}) {
  const { t } = useTranslation();
  const counts = lineCounts(lines);
  const toggle = (region: string, on: boolean) =>
    onChange({ ...filter, regions: on ? [...filter.regions, region] : filter.regions.filter((r) => r !== region) });
  return (
    <>
      <FilterGroup title={t("modelPages.line.policy")} chosen={Number(filter.noTraining) + Number(filter.noRetention)}>
        <FilterCheck
          label={t("modelPages.line.noTraining")}
          count={counts.noTraining}
          checked={filter.noTraining}
          onChange={(noTraining) => onChange({ ...filter, noTraining })}
        />
        <FilterCheck
          label={t("modelPages.line.noRetention")}
          count={counts.noRetention}
          checked={filter.noRetention}
          onChange={(noRetention) => onChange({ ...filter, noRetention })}
        />
      </FilterGroup>
      {counts.regions.length ? (
        <FilterGroup title={t("modelPages.line.region")} chosen={filter.regions.length}>
          {counts.regions.map(([region, count]) => (
            <FilterCheck
              key={region}
              label={region}
              count={count}
              checked={filter.regions.includes(region)}
              onChange={(on) => toggle(region, on)}
            />
          ))}
        </FilterGroup>
      ) : null}
    </>
  );
}

// policyText says what a line's terms do with requests, 待定 until an operator records them.
function usePolicyText() {
  const { t } = useTranslation();
  return (line: Line) => {
    if (line.trains_on_requests === "unknown") return t("modelPages.pending");
    const training = t(line.trains_on_requests === "no" ? "modelPages.line.trainsNo" : "modelPages.line.trainsYes");
    if (line.retention_days === undefined) return training;
    const keeping = line.retention_days
      ? t("modelPages.line.kept", { count: line.retention_days })
      : t("modelPages.line.notKept");
    return t("modelPages.line.policyText", { training, keeping });
  };
}

function LineTable({ lines }: { lines: readonly Line[] }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const policy = usePolicyText();
  const head = t("modelPages.line.head", { returnObjects: true });
  const missing = t("modelPages.missing");
  return (
    <BoardTable
      label={t("modelPages.line.table")}
      cards
      template={{
        wide: "minmax(0, 1.5fr) minmax(0, 1.3fr) 132px 72px 84px 96px 52px",
        tablet: "minmax(0, 1.5fr) minmax(0, 1.3fr) 128px 72px 52px",
      }}
      columns={[
        { key: "line", head: head.line },
        { key: "data", head: head.data },
        { key: "up", head: head.up, end: true },
        { key: "first", head: head.first, end: true },
        { key: "speed", head: head.speed, end: true, hide: "tablet" },
        { key: "week", head: head.week, end: true, hide: "tablet" },
        { key: "models", head: head.models, end: true, hide: "phone" },
      ]}
      rows={lines.map((line) => ({
        key: line.id,
        href: `/models?line=${encodeURIComponent(line.id)}`,
        cells: [
          <MarkedName key="n" mark={line.name} name={line.name} sub={line.region} />,
          policy(line),
          <Uptime
            key="u"
            text={
              line.availability?.counted ? format.uptime(line.availability.counted, line.availability.failed) : missing
            }
            days={(line.daily_availability ?? []).map((day) => day.counted > 0 && day.failed / day.counted > badDay)}
          />,
          line.first_token_ms_p50 === undefined ? missing : format.seconds(line.first_token_ms_p50),
          line.tokens_per_second_p50 === undefined ? missing : Math.round(line.tokens_per_second_p50),
          line.tokens_week === undefined ? missing : format.tokens(line.tokens_week),
          line.models.length,
        ],
      }))}
    />
  );
}
