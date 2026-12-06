import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { Field, MetricStrip, Notice, PageHead, StatusDot, type StripItem, TextLink, useFormat } from "@axiom/ui";
import { type InfiniteData, type UseInfiniteQueryResult, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCallColumns } from "../call-columns";
import { CallDrawer } from "../call-drawer";
import { type Columns, ListTable, useMoreConditions } from "../list-table";
import en from "../locales/en/calls";
import enMonitor from "../locales/en/monitor";
import zh from "../locales/zh/calls";
import zhMonitor from "../locales/zh/monitor";
import { Freshness } from "../monitor-tabs";
import type { CallsEmptyKind } from "../overview";
import { callsArchivedWhole, callsCoverage, callsEmptyKind, lastDay } from "../overview";
import { usePanelSteps } from "../panel-steps";
import { ChoiceFilter, FilterBar, PageBody, ShortId, text, toInstant, toLocalInput } from "../parts";
import { adminPlugins, callPlugin } from "../plugins";
import { logRetentionQuery } from "../policy-queries";
import { adminCallsQuery, overviewQuery } from "../queries";

export const messages = { zh: { calls: zh }, en: { calls: en } };
export const namespaces = { monitor: { zh: zhMonitor, en: enMonitor } };

type Call = AdminSchemas["AdminCallSummary"];

type CallFilters = {
  account_id?: string;
  request_id?: string;
  site_id?: string;
  model?: string;
  status?: "ok" | "error";
  plugin?: AdminSchemas["AdminPlugin"];
  since?: string;
  until?: string;
};

// Whether the address names a condition the form under 更多条件 holds (the result is the segment's, the site a notice's).
const narrowedExactly = (filters: CallFilters) =>
  Boolean(
    filters.account_id || filters.request_id || filters.model || filters.plugin || filters.since || filters.until,
  );

function narrowed(filters: CallFilters): boolean {
  return narrowedExactly(filters) || Boolean(filters.site_id || filters.status);
}

// An older node does not know the model and result filters: it answers without echoing them, and its rows were not
// narrowed, so the page says so instead of passing them off as the filtered result.
export function unfiltered(filters: CallFilters, page: AdminSchemas["AdminCallList"] | undefined): boolean {
  return (
    (filters.site_id !== undefined && page?.site_filter === undefined) ||
    (filters.model !== undefined && page?.model_filter === undefined) ||
    (filters.status !== undefined && page?.status_filter === undefined)
  );
}

// What the filter form means in the address: text that is blank narrows nothing, and a time is the instant it names.
function callSearch(values: Record<string, string>, site?: string, status?: CallFilters["status"]) {
  return {
    account_id: text(values.account_id),
    request_id: text(values.request_id),
    site_id: site,
    model: text(values.model),
    status,
    plugin: callPlugin(values.plugin),
    since: toInstant(values.since),
    until: toInstant(values.until),
  };
}

// Any loaded page without the echo means an older node answered part of this list: the model, result and site filters
// did not narrow it, so the page says so for the whole list.
export function anyUnfiltered(filters: CallFilters, pages: readonly AdminSchemas["AdminCallList"][]): boolean {
  return pages.some((page) => unfiltered(filters, page));
}

// What an empty list says without calling a partly archived window archived, or claiming a filter ruled out calls that were
// archived.
function emptyWords(t: TFunction, kind: CallsEmptyKind) {
  switch (kind) {
    case "archived":
      return { title: t("calls.archived.title"), body: t("calls.archived.body") };
    case "retainedFiltered":
      return { title: t("calls.retainedFiltered.title"), body: t("calls.retainedFiltered.body") };
    case "retainedWindow":
      return { title: t("calls.retainedWindow.title"), body: t("calls.retainedWindow.body") };
    case "filtered":
      return { title: t("calls.noMatch.title"), body: t("calls.noMatch.body") };
    case "window":
      return { title: t("calls.empty.title"), body: t("calls.empty.body") };
  }
}

// CoverageNotice says how far back the log answers, and stays silent when every loaded page covers the window.
function CoverageNotice({
  coverage,
  availableSince,
}: {
  coverage: boolean | undefined;
  availableSince: string | undefined;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  if (coverage === undefined) {
    return <Notice>{t("calls.coverageUnavailable")}</Notice>;
  }
  if (!coverage) {
    return null;
  }
  return (
    <Notice>
      {availableSince
        ? t("calls.incomplete", { since: format.dateTime(new Date(availableSince)) })
        : t("calls.incompleteUnknown")}
    </Notice>
  );
}

type Status = "all" | "ok" | "error";
const statuses = ["all", "ok", "error"] as const satisfies readonly Status[];

// Whether a loaded call is one the box asks for: its text is looked for, in any case, in the request, account, model and
// the plugins it used. The API has no free-text search, so this narrows what is loaded and no more.
const matches = (call: Call, word: string) =>
  [call.id, call.account_id, call.model, ...(call.plugins ?? []).map((run) => run.plugin)].some((field) =>
    field?.toLowerCase().includes(word),
  );

// The list of calls and, over it, one call's detail (adPg_calls in admin_pages_c.js). Whoever may search calls reads the
// summary of each; the lines a request went through and what it cost upstream are the operator's, and the drawer asks
// for them only when the session may inspect. The box narrows the calls loaded; the result is the server's, and the exact
// conditions (account, request, model, plugin, time) are folded behind 更多条件.
export default function Calls() {
  const { t } = useTranslation();
  const filters = useSearch({ from: "/app/calls" });
  const calls = useInfiniteQuery(adminCallsQuery({ ...filters }));
  const [text, setText] = useState("");
  const word = text.trim().toLowerCase();
  const loaded = calls.data?.pages.flatMap((page) => page.data ?? []) ?? [];
  const rows = loaded.filter((call) => matches(call, word));
  const [selected, select] = useState<string>();
  const open = rows.find((call) => call.id === selected);
  const steps = usePanelSteps(rows, selected ?? "", (call) => call.id, select);
  return (
    <>
      <PageBody>
        <PageHead
          title={t("shell.nav.calls")}
          actions={<Freshness readAt={calls.dataUpdatedAt} read="admin-calls" />}
        />
        <Strip />
        {filters.site_id ? (
          <Notice>
            {t("calls.filters.siteScoped")}{" "}
            <TextLink>
              <Link to="/calls" search={{ ...filters, site_id: undefined }}>
                {t("calls.filters.allSites")}
              </Link>
            </TextLink>
          </Notice>
        ) : null}
        <CallsList
          calls={calls}
          filters={filters}
          rows={rows}
          loaded={loaded.length}
          search={{ text, setText }}
          selected={{ id: selected, select }}
        />
      </PageBody>
      {open ? <CallDrawer call={open} steps={steps} onClose={() => select(undefined)} /> : null}
    </>
  );
}

// The calls as a list: the box over what is loaded, the result segment and the exact conditions under 更多条件, and over the
// rows what an older node could not do and how far back the log answers.
function CallsList({
  calls,
  filters,
  rows,
  loaded,
  search,
  selected,
}: {
  calls: UseInfiniteQueryResult<InfiniteData<AdminSchemas["AdminCallList"]>>;
  filters: CallFilters;
  rows: Call[];
  loaded: number;
  search: { text: string; setText: (text: string) => void };
  selected: { id: string | undefined; select: (id: string | undefined) => void };
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pages = calls.data?.pages ?? [];
  const coverage = calls.data ? callsCoverage(pages) : false;
  const first = pages[0];
  const emptyKind = callsEmptyKind(
    coverage,
    callsArchivedWhole(coverage, first?.available_since, first?.until),
    narrowed(filters),
  );
  const more = useMoreConditions(t("calls.more"), <Filters filters={filters} />, narrowedExactly(filters));
  const columns = useCallsColumns();
  const foot = useRetentionFoot();
  return (
    <ListTable<Call, Status>
      label={t("shell.nav.calls")}
      unit={t(calls.hasNextPage ? "calls.unitLoaded" : "calls.unit")}
      search={{ label: t("calls.search"), value: search.text, onChange: search.setText }}
      filter={{
        label: t("calls.col.result"),
        value: filters.status ?? "all",
        options: statuses.map((value) => ({ value, label: t(`calls.filters.${value}`) })),
        onChange: (value) =>
          void navigate({ to: "/calls", search: { ...filters, status: value === "all" ? undefined : value } }),
      }}
      query={calls}
      rows={rows}
      loaded={loaded}
      columns={columns}
      rowKey={(call) => call.id ?? ""}
      selected={selected.id}
      onOpen={(call) => selected.select(call.id)}
      narrowed={Boolean(search.text.trim())}
      empty={emptyWords(t, emptyKind)}
      notice={
        <>
          {calls.data && anyUnfiltered(filters, pages) ? <Notice>{t("calls.filters.unsupported")}</Notice> : null}
          <CoverageNotice coverage={coverage} availableSince={first?.available_since} />
        </>
      }
      foot={foot}
      {...more}
    />
  );
}

// What the log still holds, under the rows, and the way to change it: the retention is a setting of the gateway (the design
// opens it in a dialog here). Only for a session that may read it, and once it has been read.
function useRetentionFoot() {
  const { t } = useTranslation();
  const retention = useQuery({ ...logRetentionQuery, enabled: can(useSession(), "sites.manage") });
  if (retention.data?.hot_days === undefined) return undefined;
  return (
    <>
      <span>{t("calls.retained", { count: retention.data.hot_days })}</span>
      <TextLink>
        <Link to="/settings/gateway">{t("calls.retention")}</Link>
      </TextLink>
    </>
  );
}

// The four numbers over the list, from the dashboard's one request for the last 24 hours, so each reads the same as
// there. A session that may not read the dashboard, a node that has not got it and a number the node does not give
// leave their place out; nothing here is made up.
function Strip() {
  const { t } = useTranslation();
  const format = useFormat();
  const allowed = can(useSession(), "sites.manage");
  const [anchor] = useState(() => new Date());
  const window = useMemo(() => lastDay(anchor), [anchor]);
  const overview = useQuery({ ...overviewQuery(window.since, window.until), enabled: allowed });
  const data = overview.data;
  if (!data) return null;
  const items: StripItem[] = [];
  if (data.calls !== undefined) {
    items.push({
      key: "requests",
      label: t("calls.strip.requests"),
      value: format.number(data.calls),
      note: data.calls_incomplete ? t("calls.strip.incomplete") : t("calls.strip.requestsNote"),
    });
    if (data.errors !== undefined && data.calls > 0) {
      items.push({
        key: "failRate",
        label: t("calls.strip.failRate"),
        value: format.decimal(((data.errors / data.calls) * 100).toFixed(2)),
        suffix: "%",
        note: t("calls.strip.failRateNote", { count: data.errors }),
        link: <Link to="/calls" search={{ status: "error" }} />,
      });
    }
  }
  if (data.first_token_ms_p50 !== undefined) {
    items.push({
      key: "firstToken",
      label: t("calls.strip.firstToken"),
      value: format.decimal((data.first_token_ms_p50 / 1000).toFixed(2)),
      suffix: t("calls.strip.seconds"),
      note: t("calls.strip.firstTokenNote"),
    });
  }
  if (data.revenue !== undefined) {
    items.push({
      key: "revenue",
      label: t("calls.strip.revenue"),
      value: format.money(data.revenue),
      note: t("calls.strip.revenueNote"),
    });
  }
  return items.length ? <MetricStrip label={t("calls.strip.label")} items={items} /> : null;
}

function Filters({ filters }: { filters: CallFilters }) {
  const navigate = useNavigate();
  return (
    <FilterBar
      values={filters}
      onApply={(values) => navigate({ to: "/calls", search: callSearch(values, filters.site_id, filters.status) })}
    >
      <Searches filters={filters} />
      <Choices filters={filters} />
      <Window filters={filters} />
    </FilterBar>
  );
}

// What a call is found by: the account, the request and the model, each exact.
function Searches({ filters }: { filters: CallFilters }) {
  const { t } = useTranslation();
  return (
    <>
      <Field
        label={t("calls.filters.account")}
        hint={t("calls.filters.accountHint")}
        name="account_id"
        defaultValue={filters.account_id}
        maxLength={64}
        autoComplete="off"
        spellCheck={false}
      />
      <Field
        label={t("calls.filters.request")}
        hint={t("calls.filters.requestHint")}
        name="request_id"
        defaultValue={filters.request_id}
        autoComplete="off"
        spellCheck={false}
      />
      <Field
        label={t("calls.filters.model")}
        hint={t("calls.filters.modelHint")}
        name="model"
        defaultValue={filters.model}
        maxLength={200}
        autoComplete="off"
        spellCheck={false}
      />
    </>
  );
}

// What it used.
function Choices({ filters }: { filters: CallFilters }) {
  const { t } = useTranslation();
  return (
    <ChoiceFilter
      label={t("calls.filters.plugin")}
      name="plugin"
      value={filters.plugin}
      any={t("calls.filters.anyPlugin")}
      options={adminPlugins.map((plugin) => ({ value: plugin, label: t(`calls.plugin.${plugin}`) }))}
    />
  );
}

// When it was made.
function Window({ filters }: { filters: CallFilters }) {
  const { t } = useTranslation();
  return (
    <>
      <Field
        label={t("calls.filters.since")}
        name="since"
        type="datetime-local"
        defaultValue={toLocalInput(filters.since)}
      />
      <Field
        label={t("calls.filters.until")}
        name="until"
        type="datetime-local"
        defaultValue={toLocalInput(filters.until)}
      />
    </>
  );
}

// A call's plugins, one line each, so the list shows which requests searched the web or read a file; a run that failed
// has the red dot (a kind is written as words, never a tag).
function PluginRuns({ call }: { call: Call }) {
  const { t } = useTranslation();
  if (!call.plugins?.length) return "—";
  return call.plugins.map((run) => (
    <div key={run.plugin}>
      {run.ok ? t(`calls.plugin.${run.plugin}`) : <StatusDot tone="bad">{t(`calls.plugin.${run.plugin}`)}</StatusDot>}
    </div>
  ));
}

function useCallsColumns(): Columns<Call> {
  const { t } = useTranslation();
  const format = useFormat();
  const { at, id, account, model } = useCallColumns();
  // The design's columns, where the plugins stand in the line's place and how long a call took in the first token's: the
  // summary has neither a line nor a first token (AdminCallSummary). The account shows from a tablet, as the design's,
  // by the end of its ID (the drawer has the whole of it to copy).
  return [
    at,
    id,
    {
      ...account,
      from: "sm",
      cell: (call) => <ShortId id={call.account_id} />,
    },
    model,
    { key: "plugins", header: t("calls.col.plugins"), from: "lg", cell: (call) => <PluginRuns call={call} /> },
    {
      key: "latency",
      header: t("calls.col.latency"),
      align: "end",
      from: "lg",
      sort: (call) => call.latency_ms,
      cell: (call) => (call.latency_ms === undefined ? "—" : t("calls.ms", { ms: format.number(call.latency_ms) })),
    },
    {
      key: "price",
      header: t("calls.col.price"),
      align: "end",
      from: "sm",
      cell: (call) => (call.price ? format.money(call.price) : "—"),
    },
    {
      key: "result",
      header: t("calls.col.result"),
      cell: (call) => (
        <StatusDot tone={call.error_kind ? "bad" : "ok"}>
          {call.error_kind ? t("calls.failed") : t("calls.ok")}
        </StatusDot>
      ),
    },
  ];
}
