import { ApiError } from "@axiom/api";
import {
  ActionButton,
  classes,
  DataState,
  Glyph,
  SegmentedControl,
  SidePanel,
  shared,
  Toast,
  useUrlParams,
} from "@axiom/ui";
import { type ReactNode, useContext, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShellContext } from "../models-frame";
import type { Catalog, Entry } from "./catalog";
import { CompareBar } from "./compare-bar";
import { toggleCompare, useCompare } from "./compare-store";
import { useCatalog } from "./data";
import { AskLink, PageFoot } from "./feedback";
import { FilterPanel } from "./filter-panel";
import {
  chipsOf,
  cleared,
  type Filters,
  filterDefaults,
  matches,
  paramsOf,
  parseFilters,
  type Sort,
  sorts,
  summary,
  type View,
  visible,
} from "./filters";
import { useFlip } from "./flip";
import { useLayout } from "./layout";
import { FilterChips, TypeTabs } from "./list-bar";
import { loadingCatalog, Placeholder } from "./loading";
import { ModelCard } from "./model-card";
import s from "./model-list.module.css";
import { ModelTable } from "./model-table";

const defaults = parseFilters(filterDefaults);
const noop = () => {};
const nonePicked: readonly string[] = [];

// 全部模型: the filter column, the title with its count and the search, the type tabs, the view and the sort, the chosen
// conditions, the note, the models as cards or a table, and the compare bar. Everything the visitor chose is in the
// address.
export function ModelList() {
  const { t } = useTranslation();
  const { visitor, name } = useContext(ShellContext);
  const query = useCatalog(visitor);
  const [params, setParams] = useUrlParams(filterDefaults);
  const filters = useMemo(() => parseFilters(params), [params]);
  const onChange = (next: Filters) => setParams(paramsOf(next));
  const unknownSite = query.error instanceof ApiError && query.error.status === 404;
  return (
    <div className={s.page}>
      {unknownSite ? (
        <Shell filters={filters} onChange={onChange}>
          <p className={s.empty}>{t("modelList.list.unavailable")}</p>
        </Shell>
      ) : (
        <DataState
          query={query}
          page
          skeleton={
            <Placeholder>
              <Loaded catalog={loadingCatalog} filters={defaults} onChange={noop} loading />
            </Placeholder>
          }
        >
          {(data) => (
            <Loaded catalog={data.catalog} filters={filters} onChange={onChange} member={visitor.status === "member"} />
          )}
        </DataState>
      )}
      <PageFoot site={name} />
    </div>
  );
}

function Shell({
  filters,
  onChange,
  children,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className={s.main}>
      <div className={s.head}>
        <h1 className={s.title}>{t("modelList.title")}</h1>
        <Search value={filters.q} onChange={(q) => onChange({ ...filters, q })} />
      </div>
      {children}
    </section>
  );
}

function Search({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const { t } = useTranslation();
  return (
    <label className={s.search}>
      <Glyph name="search" />
      <input
        className={shared.bareInput}
        type="search"
        value={value}
        placeholder={t("modelList.list.search")}
        aria-label={t("modelList.list.searchLabel")}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

// The page drawn, or, with `loading`, drawn as the skeleton of the page with the shape of an answer: nobody has picked
// any of those models, and nobody can reach it.
type LoadedProps = {
  catalog: Catalog;
  filters: Filters;
  onChange: (f: Filters) => void;
  member?: boolean;
  loading?: boolean;
};

function Loaded({ catalog, filters, onChange, member = false, loading = false }: LoadedProps) {
  const { t } = useTranslation();
  const layout = useLayout();
  const [sheet, setSheet] = useState(false);
  const entries = catalog.entries;
  const shown = useMemo(() => visible(entries, filters), [entries, filters]);
  const head = summary(entries, shown);
  const panel = <FilterPanel entries={entries} filters={filters} onChange={onChange} member={member} />;
  const view: View = layout === "phone" ? "card" : filters.view;
  return (
    <div className={classes(s.layout, layout === "desk" && s.desk)}>
      {layout === "desk" ? (
        <aside className={s.side} aria-label={t("modelList.filter.label")}>
          {panel}
        </aside>
      ) : null}
      <section className={s.main}>
        <div className={s.head}>
          <div>
            <h1 className={s.title}>{t("modelList.title")}</h1>
            <p className={s.sub}>
              {t(head.found ? "modelList.list.found" : "modelList.list.all", {
                count: head.count,
                makers: head.makers,
              })}
            </p>
          </div>
          <Search value={filters.q} onChange={(q) => onChange({ ...filters, q })} />
        </div>
        <Controls
          entries={entries}
          filters={filters}
          onChange={onChange}
          layout={layout}
          onSheet={() => setSheet(true)}
        />
        <FilterChips filters={filters} onChange={onChange} entries={entries} />
        <p className={s.note}>{t("modelList.list.note")}</p>
        <Results
          catalog={catalog}
          shown={shown}
          filters={filters}
          onChange={onChange}
          member={member}
          view={view}
          loading={loading}
        />
      </section>
      {sheet ? (
        <SidePanel
          title={t("modelList.filter.label")}
          onClose={() => setSheet(false)}
          footer={<SheetFoot entries={entries} filters={filters} onChange={onChange} onDone={() => setSheet(false)} />}
        >
          {panel}
        </SidePanel>
      ) : null}
    </div>
  );
}

function SheetFoot({
  entries,
  filters,
  onChange,
  onDone,
}: {
  entries: readonly Entry[];
  filters: Filters;
  onChange: (f: Filters) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const n = entries.filter((entry) => matches(entry, filters)).length;
  return (
    <>
      <ActionButton onClick={() => onChange(cleared(filters))}>{t("modelList.filter.clear")}</ActionButton>
      <ActionButton variant="pri" wide onClick={onDone}>
        {t("modelList.filter.show", { count: n })}
      </ActionButton>
    </>
  );
}

function Controls({
  entries,
  filters,
  onChange,
  layout,
  onSheet,
}: {
  entries: readonly Entry[];
  filters: Filters;
  onChange: (f: Filters) => void;
  layout: ReturnType<typeof useLayout>;
  onSheet: () => void;
}) {
  const { t } = useTranslation();
  const active = chipsOf(filters).length;
  const tabs = <TypeTabs entries={entries} filters={filters} onChange={onChange} />;
  const button = (
    <button type="button" className={s.filterButton} aria-haspopup="dialog" onClick={onSheet}>
      {t("modelList.filter.button")}
      {active ? <em className={shared.count}>{active}</em> : null}
    </button>
  );
  const viewSeg = (
    <SegmentedControl<View>
      label={t("modelList.list.view")}
      value={filters.view}
      options={[
        { value: "card", label: t("modelList.list.card") },
        { value: "table", label: t("modelList.list.table") },
      ]}
      onChange={(view) => onChange({ ...filters, view })}
    />
  );
  const sortSeg = (
    <SegmentedControl<Sort>
      label={t("modelList.list.sortLabel")}
      value={filters.sort}
      options={sorts.map((sort) => ({ value: sort, label: t(`modelList.list.sort.${sort}`) }))}
      onChange={(sort) => onChange({ ...filters, sort })}
    />
  );
  if (layout === "desk") {
    return (
      <div className={s.bar}>
        {tabs}
        <span className={s.gap} />
        {viewSeg}
        {sortSeg}
      </div>
    );
  }
  return (
    <>
      <div className={s.bar}>{tabs}</div>
      <div className={s.bar}>
        {button}
        <span className={s.gap} />
        {layout === "tablet" ? viewSeg : null}
        <div className={s.scroll}>{sortSeg}</div>
      </div>
    </>
  );
}

function Results({
  catalog,
  shown,
  filters,
  onChange,
  member,
  view,
  loading,
}: {
  catalog: Catalog;
  shown: readonly Entry[];
  filters: Filters;
  onChange: (f: Filters) => void;
  member: boolean;
  view: View;
  loading: boolean;
}) {
  const { t } = useTranslation();
  const layout = useLayout();
  const stored = useCompare();
  const picked = loading ? nonePicked : stored;
  const [toast, setToast] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const list = useRef<HTMLDivElement>(null);
  useFlip(list, `${view} ${shown.map((entry) => entry.id).join(" ")}`);
  const pick = (entry: Entry) => {
    if (toggleCompare(entry.id) === "full") setToast(t("modelList.compare.tooMany"));
  };
  const nameOf = (id: string) => catalog.byId.get(id)?.name ?? id;
  if (shown.length === 0) {
    return (
      <div className={s.none}>
        <p>{t("modelList.list.empty")}</p>
        <div>
          <ActionButton onClick={() => onChange(cleared(filters))}>{t("modelList.list.clearFilters")}</ActionButton>
          <AskLink search={filters.q} />
        </div>
      </div>
    );
  }
  const tick = layout === "desk";
  return (
    <>
      <div ref={list} className={s.results}>
        {view === "table" ? (
          <ModelTable entries={shown} now={now} member={member} tick={tick} picked={picked} onPick={pick} />
        ) : (
          <div className={s.cards}>
            {shown.map((entry) => (
              <div key={entry.id} data-flip={entry.id}>
                <ModelCard
                  entry={entry}
                  now={now}
                  member={member}
                  tick={tick}
                  phone={layout === "phone"}
                  picked={picked.includes(entry.id)}
                  onPick={() => pick(entry)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
      <p className={s.end}>
        <AskLink search={filters.q} />
      </p>
      <CompareBar picked={picked} nameOf={nameOf} phone={layout === "phone"} />
      {toast ? <Toast message={toast} kind="info" onDismiss={() => setToast(null)} /> : null}
    </>
  );
}
