import type { AdminSchemas } from "@axiom/api";
import { can, LoadMore, useSession } from "@axiom/app";
import { AdminCard, AdminSegment, DataTable, DrawerFacts, PageTabs, TableToolbar } from "@axiom/boards/ds";
import { ActionButton, DataState, EmptyState, StatusDot, useFormat } from "@axiom/ui";
import { type UseQueryResult, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { type ComponentProps, type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CardGrid, PluginCardFrame, SectionHeading } from "../../../packages/boards/src/ds-admin-supply";
import { useCallColumns } from "../call-columns";
import { CallDrawer } from "../call-drawer";
import { pluginStatsQuery } from "../content-queries";
import { FileParserSettings, TestParserButton } from "../file-parser-settings";
import { emptyOf } from "../loaded-search";
import enMonitor from "../locales/en/monitor";
import zhMonitor from "../locales/zh/monitor";
import { Freshness } from "../monitor-tabs";
import { lastDay } from "../overview";
import { usePanelSteps } from "../panel-steps";
import { PageBody } from "../parts";
import { type AdminPlugin, adminPlugins, notBuilt, pluginCallMatches } from "../plugins";
import { adminCallsQuery, fileParserSettingsQuery, searchSettingsQuery } from "../queries";
import { AddEngineButton, SearchSettings } from "../search-settings";
import { usePageScope } from "../setting-rows";
import { PluginTotal } from "./plugin-bars";

type Stat = AdminSchemas["PluginStat"];
type Call = AdminSchemas["AdminCallSummary"];
type Run = NonNullable<Call["plugins"]>[number];

// The plugins page has three tabs, each its own address: the overview, and the two settings the plugins are set up from
// (the search engines and the file parser, which were sections of the settings page before).
const tabs = [
  { key: "overview", to: "/plugins" },
  { key: "web", to: "/plugins/web" },
  { key: "file", to: "/plugins/file" },
] as const;

// The refresh button's words are the monitor's.
export const namespaces = { monitor: { zh: zhMonitor, en: enMonitor } };

const settingsOf = { web: "/plugins/web", "file-parser": "/plugins/file" } as const;

// Which of the loaded requests the list shows: all, or those a plugin run failed in.
const results = ["all", "failed"] as const;
type Result = (typeof results)[number];

export default function Plugins() {
  const { t } = useTranslation();
  const [anchor] = useState(() => new Date());
  const window = useMemo(() => lastDay(anchor), [anchor]);
  const stats = useQuery(pluginStatsQuery(window.since, window.until));
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const tab = tabs.find((item) => pathname.endsWith(item.to)) ?? tabs[0];
  const reach = usePageScope("platform");
  return (
    <PageBody
      title={t("shell.nav.plugins")}
      scope={tab.key === "overview" ? undefined : reach}
      actions={
        tab.key === "overview" ? (
          <Freshness readAt={stats.dataUpdatedAt} read="plugin-stats" />
        ) : tab.key === "web" ? (
          <AddEngineButton />
        ) : tab.key === "file" ? (
          <TestParserButton />
        ) : undefined
      }
      tabs={
        <PageTabs
          label={t("plugins.tabsLabel")}
          items={tabs.map((item) => ({
            label: t(`plugins.tabs.${item.key}`),
            current: item.key === tab.key,
            href: router.buildLocation({ to: item.to }).href,
            onSelect: () => void navigate({ to: item.to }),
          }))}
        />
      }
    >
      {tab.key === "web" ? (
        <SearchSettings />
      ) : tab.key === "file" ? (
        <FileParserSettings />
      ) : (
        <Overview stats={stats} />
      )}
    </PageBody>
  );
}

// How the plugins were used over the last 24 hours, and the requests that used one. The window is fixed when the page
// opens, so the cards and the list describe the same hours. A part the node cannot answer yet (501) is left out
// without a word; when both are, the page says what it says before any request has used a plugin.
function Overview({ stats }: { stats: UseQueryResult<AdminSchemas["PluginStats"]> }) {
  const { t } = useTranslation();
  const canSearch = can(useSession(), "calls.search");
  const hasStats = !notBuilt(stats.error);
  return (
    <>
      {hasStats ? (
        <DataState query={stats}>
          {(data) => (
            <CardGrid>
              {adminPlugins
                .flatMap((plugin) => data.plugins.find((stat) => stat.plugin === plugin) ?? [])
                .map((stat) => (
                  <PluginCard key={stat.plugin} stat={stat} />
                ))}
            </CardGrid>
          )}
        </DataState>
      ) : null}
      {canSearch ? <Recent /> : null}
      {!hasStats && !canSearch ? (
        <EmptyState title={t("plugins.noEmpty.title")}>{t("plugins.noEmpty.body")}</EmptyState>
      ) : null}
    </>
  );
}

// A plugin's time in seconds to two places, as the board writes it.
const useSeconds = () => {
  const { t } = useTranslation();
  const format = useFormat();
  return (ms: number) => t("plugins.seconds", { seconds: format.decimal((ms / 1000).toFixed(2)) });
};

// What a plugin charged, with its backends' cost beside it; an amount the node could not work out is a dash.
function Charged({ stat }: { stat: Stat }) {
  const { t } = useTranslation();
  const format = useFormat();
  const revenue = stat.revenue ? format.money(stat.revenue) : "—";
  return stat.cost ? t("plugins.revenueCost", { revenue, cost: format.money(stat.cost) }) : revenue;
}

// What a plugin runs on now: the search engine requests use unless they name one, the parser's address. Nothing when the
// settings could not be read, so a page that may not read them says nothing instead of "not set up".
function useSetup(plugin: AdminPlugin): { name: string | undefined } | undefined {
  const search = useQuery({ ...searchSettingsQuery, enabled: plugin === "web" });
  const parser = useQuery({ ...fileParserSettingsQuery, enabled: plugin === "file-parser" });
  if (plugin === "web" && search.data) {
    const engine = search.data.engines?.find((one) => one.default && one.enabled);
    return { name: search.data.engines ? engine?.name : search.data.url || undefined };
  }
  if (plugin === "file-parser" && parser.data) {
    return { name: parser.data.url || undefined };
  }
  return undefined;
}

// One plugin: how many requests used it, hour by hour, how many of its runs failed, how long it took, what it was
// charged and what its backends cost (a figure the node could not work out is a dash), and what it runs on.
function PluginCard({ stat }: { stat: Stat }) {
  const { t } = useTranslation();
  const format = useFormat();
  const seconds = useSeconds();
  const setup = useSetup(stat.plugin);
  const name = t(`calls.plugin.${stat.plugin}`);
  const points = stat.hours.map((hour) => ({ at: new Date(hour.at), calls: hour.calls }));
  return (
    <PluginCardFrame
      title={name}
      icon={stat.plugin === "web" ? "search" : "docs"}
      description={t(`plugins.what.${stat.plugin}`)}
      status={
        setup && (
          <StatusDot tone={setup.name ? "ok" : "warn"}>{t(setup.name ? "plugins.ok" : "plugins.notSet")}</StatusDot>
        )
      }
      settings={
        <ActionButton asChild>
          <Link to={settingsOf[stat.plugin]}>{t("plugins.settings")}</Link>
        </ActionButton>
      }
    >
      <PluginTotal
        requests={t("plugins.requests")}
        total={stat.calls}
        label={`${name}: ${t("plugins.hourly")}`}
        hours={points}
      />
      <DrawerFacts
        rows={[
          [
            t("plugins.failures"),
            stat.calls > 0
              ? t("plugins.failureOf", {
                  count: stat.failures,
                  rate: format.decimal(((stat.failures / stat.calls) * 100).toFixed(2)),
                })
              : "—",
          ],
          [t("plugins.meanTime"), stat.mean_ms === undefined ? "—" : seconds(stat.mean_ms)],
          // The board's rows: a parser's pages, a search's charge with its cost beside it; a search's count of
          // searches is in each request's 怎么处理的 below.
          ...(stat.plugin === "file-parser"
            ? [[t(`plugins.uses.${stat.plugin}`), format.number(stat.uses)] as const]
            : []),
          ...(stat.plugin === "web" || stat.revenue
            ? [[t("plugins.revenue"), <Charged key="charged" stat={stat} />] as const]
            : []),
          ...(setup?.name ? [[t(`plugins.setup.${stat.plugin}`), setup.name] as const] : []),
        ]}
      />
    </PluginCardFrame>
  );
}

// Why the list is empty: the search and the filter left nothing of what is loaded (the way out is to clear them), or no
// request has used the plugin (the way out is to set it up).
// With more requests still to load, it says only the loaded ones were searched, and "Load more" under the card goes on.
function RecentEmpty({
  plugin,
  loaded,
  more,
  clear,
}: {
  plugin: AdminPlugin;
  loaded: number;
  more: boolean;
  clear: () => void;
}) {
  const { t } = useTranslation();
  const kind = emptyOf({ searching: loaded > 0, more, exact: false });
  return kind !== "none" ? (
    <EmptyState
      title={t(kind === "loaded" ? "plugins.loadedNone.title" : "list.noMatch.title")}
      action={<ActionButton onClick={clear}>{t("plugins.clear")}</ActionButton>}
    >
      {kind === "loaded" ? t("plugins.loadedNone.body", { count: loaded }) : t("list.noMatch.body")}
    </EmptyState>
  ) : (
    <EmptyState
      title={t("plugins.noEmpty.title")}
      action={
        <ActionButton asChild>
          <Link to={settingsOf[plugin]}>{t("plugins.settings")}</Link>
        </ActionButton>
      }
    >
      {t("plugins.noEmpty.body")}
    </EmptyState>
  );
}

// The requests that used a plugin, newest first, through the calls list's plugin filter; a row opens the request. A search
// and a result filter narrow what is loaded.
function Recent() {
  const { t } = useTranslation();
  // The list has no "any plugin" filter, so it is one plugin at a time; the web search is the one most requests use.
  const [plugin, setPlugin] = useState<AdminPlugin>("web");
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result>("all");
  const calls = useInfiniteQuery(adminCallsQuery({ plugin }));
  const loaded = calls.data?.pages.flatMap((page) => page.data ?? []) ?? [];
  const rows = loaded.filter((call) => pluginCallMatches(call, text, result === "failed"));
  const [selected, select] = useState<string>();
  const open = rows.find((call) => call.id === selected);
  const steps = usePanelSteps(rows, selected ?? "", (call) => call.id, select);
  if (notBuilt(calls.error)) return null;
  return (
    <>
      <SectionHeading>{t("plugins.recent")}</SectionHeading>
      <TableToolbar<Result>
        label={t("plugins.recent")}
        search={{ label: t("plugins.searchLabel"), value: text, onChange: setText }}
        filter={{
          label: t("plugins.resultLabel"),
          value: result,
          options: results.map((value) => ({ value, label: t(`plugins.results.${value}`) })),
          onChange: setResult,
        }}
        count={calls.isSuccess ? { shown: rows.length, total: loaded.length } : undefined}
        unit={t(calls.hasNextPage ? "plugins.unitLoaded" : "plugins.unit")}
      >
        <AdminSegment
          label={t("plugins.filterLabel")}
          value={plugin}
          onChange={setPlugin}
          options={adminPlugins.map((item) => ({ value: item, label: t(`calls.plugin.${item}`) }))}
        />
      </TableToolbar>
      <AdminCard layout="table">
        <DataState
          query={calls}
          isEmpty={() => rows.length === 0}
          empty={
            <RecentEmpty
              plugin={plugin}
              loaded={loaded.length}
              more={calls.hasNextPage}
              clear={() => {
                setText("");
                setResult("all");
              }}
            />
          }
        >
          {() => <RecentTable rows={rows} selected={selected} onOpen={(call) => select(call.id)} />}
        </DataState>
        <LoadMore list={calls} />
      </AdminCard>
      {open ? <CallDrawer call={open} steps={steps} onClose={() => select(undefined)} /> : null}
    </>
  );
}

// A request may have used both plugins: each of its columns that belongs to a run lists one line per run.
function Runs({ call, cell }: { call: Call; cell: (run: Run) => ReactNode }) {
  const runs = call.plugins ?? [];
  if (runs.length === 0) return "—";
  return runs.map((run) => <div key={run.plugin}>{cell(run) ?? "—"}</div>);
}

function RecentTable({
  rows,
  selected,
  onOpen,
}: {
  rows: Call[];
  selected: string | undefined;
  onOpen: (call: Call) => void;
}) {
  const { t } = useTranslation();
  const { at, account, model } = useCallColumns();
  const { plugin, how, time, result, fee } = useRunColumns();
  return (
    <DataTable<Call>
      label={t("plugins.recentLabel")}
      rows={rows}
      rowKey={(call) => call.id ?? ""}
      onOpen={onOpen}
      selected={selected}
      columns={[at, plugin, how, account, { ...model, from: "lg" }, time, result, fee]}
    />
  );
}

type Column = ComponentProps<typeof DataTable<Call>>["columns"][number];

// What each plugin the request used did: its name, how it handled the request, how long it took and what it charged.
function useRunColumns(): Record<"plugin" | "how" | "time" | "result" | "fee", Column> {
  const { t } = useTranslation();
  const format = useFormat();
  const seconds = useSeconds();
  return {
    plugin: {
      key: "plugin",
      header: t("plugins.col.plugin"),
      cell: (call) => (call.plugins ?? []).map((run) => <div key={run.plugin}>{t(`calls.plugin.${run.plugin}`)}</div>),
    },
    result: {
      key: "result",
      header: t("plugins.col.result"),
      cell: (call) => (
        <Runs
          call={call}
          cell={(run) => <StatusDot tone={run.ok ? "ok" : "bad"}>{t(run.ok ? "calls.ok" : "calls.failed")}</StatusDot>}
        />
      ),
    },
    how: {
      key: "how",
      header: t("plugins.col.how"),
      from: "md",
      cell: (call) => (
        <Runs
          call={call}
          cell={(run) =>
            run.engine
              ? t(run.plugin === "web" ? "plugins.search" : "plugins.parse", {
                  engine: run.engine,
                  count: run.uses ?? 0,
                })
              : undefined
          }
        />
      ),
    },
    time: {
      key: "time",
      header: t("plugins.col.time"),
      align: "end",
      from: "md",
      cell: (call) => <Runs call={call} cell={(run) => (run.ms === undefined ? undefined : seconds(run.ms))} />,
    },
    fee: {
      key: "fee",
      header: t("plugins.col.fee"),
      align: "end",
      from: "sm",
      cell: (call) => <Runs call={call} cell={(run) => (run.price ? format.money(run.price) : undefined)} />,
    },
  };
}

export { default as messages } from "../locales/plugins";
