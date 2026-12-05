import { consoleApi, unwrap } from "@axiom/api";
import {
  BoardCard,
  BoardNote,
  BoardSection,
  CompareGrid,
  type CompareRow,
  CompareSets,
  ModelPicker,
  TrendChart,
  useFormat,
} from "@axiom/ui";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { setCompare, useCompare } from "../home/models/compare-store";
import { loadingBoard } from "../home/models/loading";
import {
  bestOf,
  compareSets,
  type Model,
  maxCompare,
  monthlyCost,
  priceOf,
  readIds,
  type Stats,
  withIds,
} from "./data";
import { BoardFrame, type Catalog, loadCatalog, makerOf, modelHref, useBoardFormat, useLoad } from "./page";

// The picked models are the selection the list and the model pages keep (home/models/compare-store.ts), and are in the
// address too (?ids=a/x,b/y), so a comparison can be shared: a link that brings ids replaces the selection, and every
// change is written to both.
function usePicked() {
  useState(() => {
    if (new URLSearchParams(window.location.search).has("ids")) setCompare(readIds(window.location.search));
  });
  const ids = useCompare();
  const change = (next: string[]) => {
    setCompare(next);
    window.history.replaceState(null, "", `${window.location.pathname}${withIds(window.location.search, next)}`);
  };
  return [ids, change] as const;
}

// The 对比 page: up to four models side by side, the best of each row marked, and their first token over the last week.
export function Compare() {
  const { t } = useTranslation();
  const query = useLoad(loadCatalog);
  const [ids, setIds] = usePicked();
  const picked = ids.flatMap((id) => query.data?.models.filter((model) => model.id === id) ?? []);
  const add = (id: string) => setIds([...ids, id].slice(0, maxCompare));
  const options = (query.data?.models ?? []).filter((model) => !ids.includes(model.id));
  return (
    <BoardFrame
      title={t("modelPages.compare.title")}
      lede={t(ids.length ? "modelPages.compare.lede" : "modelPages.compare.emptyLede")}
      actions={picked.length ? null : <AddModel models={options} onPick={add} />}
      query={query}
      skeleton={<Sets data={loadingBoard} onPick={() => {}} />}
    >
      {(data) =>
        picked.length ? (
          <>
            <Table
              models={picked}
              stats={data.stats}
              onChange={setIds}
              add={<AddModel models={options} onPick={add} />}
            />
            <FirstTokens models={picked} />
          </>
        ) : (
          <Sets data={data} onPick={setIds} />
        )
      }
    </BoardFrame>
  );
}

function AddModel({ models, onPick }: { models: readonly Model[]; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  return (
    <ModelPicker
      label={t("modelPages.compare.add")}
      placeholder={t("modelPages.compare.addSearch")}
      trigger={t("modelPages.compare.add")}
      none={(query) => t("modelPages.compare.noMatch", { query })}
      onPick={onPick}
      options={models.map((model) => {
        const input = priceOf(model, "input");
        return {
          id: model.id,
          mark: makerOf(model),
          name: model.name,
          sub: makerOf(model),
          price: input === undefined ? "" : format.usd(input),
          search: `${model.id} ${model.name} ${makerOf(model)}`,
        };
      })}
    />
  );
}

function Sets({ data, onPick }: { data: Catalog; onPick: (ids: string[]) => void }) {
  const { t } = useTranslation();
  const sets = compareSets(data.models, data.stats);
  const byId = (id: string) => data.models.find((model) => model.id === id);
  const set = (key: "flagship" | "coding" | "cheapest" | "chinese", ids: readonly string[]) => {
    const models = ids.flatMap((id) => byId(id) ?? []);
    return {
      key,
      title: t(`modelPages.compare.sets.${key}.title`),
      lede: t(`modelPages.compare.sets.${key}.lede`),
      marks: models.map(makerOf),
      names: models.length
        ? models.map((model) => model.name).join(t("modelPages.compare.list"))
        : t("modelPages.compare.setPending"),
      pending: models.length < 2,
    };
  };
  const all = { flagship: sets.flagship, coding: [], cheapest: sets.cheapest, chinese: [] };
  return (
    <CompareSets
      pendingTag={t("modelPages.pending")}
      sets={(["flagship", "coding", "cheapest", "chinese"] as const).map((key) => set(key, all[key]))}
      onPick={(key) => onPick([...all[key as keyof typeof all]])}
    />
  );
}

type Best = "cheapest" | "least" | "longest" | "fastest" | "highest" | "most";
type Shown = ReturnType<typeof useShown>;
type Note = "perMillion" | "monthNote" | "medianWeek" | "lastWeek";

// A row of amounts: what each model's figure is, which way is better and what the best is called, how it reads, and
// whether it is drawn as a bar against the row's largest (availability is not: its values all sit near the top).
type Amount = {
  key: string;
  label:
    | "input"
    | "output"
    | "cacheRead"
    | "month"
    | "context"
    | "maxOutput"
    | "first"
    | "speed"
    | "up"
    | "lines"
    | "week";
  value: (model: Model, stats?: Stats) => number | undefined;
  better: "low" | "high";
  best: Best;
  show: keyof Shown;
  note?: Note;
  bar?: false;
};

const isText = (model: Model) => (model.type ?? "text") === "text";
const textPrice = (item: "input" | "output" | "cache_read") => (model: Model) =>
  isText(model) ? priceOf(model, item) : undefined;

const priceRows: readonly Amount[] = [
  {
    key: "input",
    label: "input",
    value: textPrice("input"),
    better: "low",
    best: "cheapest",
    show: "usd",
    note: "perMillion",
  },
  {
    key: "output",
    label: "output",
    value: textPrice("output"),
    better: "low",
    best: "cheapest",
    show: "usd",
    note: "perMillion",
  },
  {
    key: "cache",
    label: "cacheRead",
    value: textPrice("cache_read"),
    better: "low",
    best: "cheapest",
    show: "usd",
    note: "perMillion",
  },
  {
    key: "month",
    label: "month",
    value: (m) => (isText(m) ? monthlyCost(m) : undefined),
    better: "low",
    best: "least",
    show: "usd",
    note: "monthNote",
  },
];
const specRows: readonly Amount[] = [
  {
    key: "context",
    label: "context",
    value: (m) => m.context_length || undefined,
    better: "high",
    best: "longest",
    show: "size",
  },
  {
    key: "max",
    label: "maxOutput",
    value: (m) => m.max_output || undefined,
    better: "high",
    best: "longest",
    show: "size",
  },
];
const axiomRows: readonly Amount[] = [
  {
    key: "first",
    label: "first",
    value: (_, s) => s?.first_token_ms_p50,
    better: "low",
    best: "fastest",
    show: "seconds",
    note: "medianWeek",
  },
  {
    key: "speed",
    label: "speed",
    value: (_, s) => s?.tokens_per_second_p50,
    better: "high",
    best: "fastest",
    show: "speed",
  },
  {
    key: "up",
    label: "up",
    value: (_, s) =>
      s?.availability?.counted ? (s.availability.counted - s.availability.failed) / s.availability.counted : undefined,
    better: "high",
    best: "highest",
    show: "uptime",
    note: "lastWeek",
    bar: false,
  },
  {
    key: "lines",
    label: "lines",
    value: (m) => m.endpoints?.length || undefined,
    better: "high",
    best: "most",
    show: "lines",
  },
  { key: "week", label: "week", value: (_, s) => s?.tokens_week, better: "high", best: "most", show: "tokens" },
];
const abilities = ["tools", "reasoning", "structured_output", "web_search", "prompt_cache"] as const;

// How each kind of amount reads.
function useShown() {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const numbers = useFormat();
  return {
    usd: format.usd,
    size: numbers.compact,
    seconds: format.seconds,
    speed: format.speed,
    uptime: (v: number) => t("modelPages.share", { value: (v * 100).toFixed(2) }),
    lines: (v: number) => t("modelPages.lines", { count: v }),
    tokens: (v: number) => t("modelPages.tokens", { value: format.tokens(v) }),
  };
}

function Table({
  models,
  stats,
  onChange,
  add,
}: {
  models: readonly Model[];
  stats: readonly Stats[];
  onChange: (ids: string[]) => void;
  add: ReactNode;
}) {
  const { t } = useTranslation();
  const ids = models.map((model) => model.id);
  const groups = useRows(models, stats);
  return (
    <CompareGrid
      missing={t("modelPages.missing")}
      add={models.length < maxCompare ? add : undefined}
      onRemove={(id) => onChange(ids.filter((one) => one !== id))}
      columns={models.map((model) => ({
        key: model.id,
        mark: makerOf(model),
        name: model.name,
        id: model.id,
        href: modelHref(model.id, "compare"),
        removeLabel: t("modelPages.compare.remove", { name: model.name }),
      }))}
      groups={groups.map((group) => ({ ...group, title: t(`modelPages.compare.groups.${group.key}`) }))}
    />
  );
}

function useRows(models: readonly Model[], stats: readonly Stats[]) {
  const { t } = useTranslation();
  const common = useTranslation("common").t as unknown as (key: string) => string;
  const format = useBoardFormat();
  const shown = useShown();
  const amount = (spec: Amount): CompareRow => {
    const values = models.map((model) =>
      spec.value(
        model,
        stats.find((one) => one.model === model.id),
      ),
    );
    const best = bestOf(values, spec.better);
    const max = Math.max(1e-9, ...values.filter((value): value is number => value !== undefined));
    return {
      key: spec.key,
      label: t(`modelPages.compare.rows.${spec.label}`),
      note: spec.note && t(`modelPages.compare.${spec.note}`),
      cells: values.map((value) =>
        value === undefined
          ? {}
          : {
              text: shown[spec.show](value),
              best: value === best ? t(`modelPages.compare.best.${spec.best}`) : undefined,
              ratio: spec.bar === false ? undefined : value / max,
            },
      ),
    };
  };
  const words = (key: "reads" | "writes" | "released", text: (model: Model) => string | undefined): CompareRow => ({
    key,
    label: t(`modelPages.compare.rows.${key}`),
    cells: models.map((model) => ({ text: text(model) })),
  });
  const names = (list: readonly string[] | undefined) =>
    list?.map((one) => t(`modelPages.compare.modalities.${one as "text"}`)).join(t("modelPages.compare.list"));
  return [
    { key: "price", rows: priceRows.map(amount) },
    {
      key: "spec",
      rows: [
        ...specRows.map(amount),
        words("reads", (model) => names(model.input_modalities)),
        words("writes", (model) => names(model.output_modalities)),
        words("released", (model) => model.released && format.day(model.released)),
      ],
    },
    {
      key: "ability",
      rows: abilities.map((name) => ({
        key: name,
        label: common(`publicModels.abilityNames.${name}`),
        cells: models.map((model) => ({
          text: t(
            (model.abilities as readonly string[]).includes(name) ? "modelPages.compare.yes" : "modelPages.compare.no",
          ),
        })),
      })),
    },
    { key: "axiom", rows: axiomRows.map(amount) },
  ] as const;
}

// The first token of each picked model through Axiom (every line together), hour by hour over the last 7 days. Only
// the hours every picked model had calls in are drawn, so no line is drawn through an hour it has no number for.
function FirstTokens({ models }: { models: readonly Model[] }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const numbers = useFormat();
  const ids = models.map((model) => model.id);
  const query = useLoad(
    (signal) =>
      Promise.all(
        models.map(async (model) => {
          const [author, name] = [model.author, model.id.slice(model.author.length + 1)];
          const speed = await unwrap(
            consoleApi.GET("/api/console/v1/models/{author}/{name}/speed", {
              params: { path: { author, name }, query: { window: "7d" } },
              signal,
            }),
          );
          const series = speed.series.find((one) => one.line === undefined && one.measure === "first_token");
          return new Map((series?.points ?? []).map((point) => [Date.parse(point.hour), point.p50]));
        }),
      ),
    ids.join(","),
  );
  const maps = query.data ?? [];
  const hours = [...(maps[0]?.keys() ?? [])].filter((hour) => maps.every((map) => map.has(hour))).sort((a, b) => a - b);
  return (
    <BoardSection title={t("modelPages.compare.chart")} lede={t("modelPages.compare.chartLede")}>
      <BoardCard>
        {hours.length ? (
          <TrendChart
            label={t("modelPages.compare.chart")}
            series={models.map((model, i) => ({
              key: model.id,
              label: model.name,
              values: hours.map((hour) => maps[i]?.get(hour) ?? 0),
            }))}
            points={hours.map((hour) => numbers.dateTimeMinute(new Date(hour)))}
            ticks={hours.flatMap((hour, at) =>
              new Date(hour).getHours() === 0 ? [{ at, label: numbers.day(new Date(hour)) }] : [],
            )}
            format={format.seconds}
          />
        ) : (
          <BoardNote>{query.status === "pending" ? "" : t("modelPages.compare.chartEmpty")}</BoardNote>
        )}
      </BoardCard>
    </BoardSection>
  );
}
