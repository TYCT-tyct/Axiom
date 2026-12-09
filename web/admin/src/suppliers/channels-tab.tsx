import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, DataTable } from "@axiom/boards/ds";
import {
  ActionButton,
  DataState,
  EmptyState,
  Initial,
  Loading,
  MetricStrip,
  MoneyText,
  Mono,
  SelectionBar,
  StatusDot,
  type StripItem,
  Text,
  useFormat,
  useSelection,
} from "@axiom/ui";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ComponentProps, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAllSuppliers } from "../all-suppliers";
import { type Line, useLines } from "../lines";
import { Named } from "../parts";
import { inboxSummaryQuery, overviewQuery, supplierQuery } from "../queries";
import { targetMonth } from "../targets";
import { say } from "../toasts";
import { BulkDialog, targetsOf } from "./bulk-dialogs";
import { keepPicked, ModeFilter, type ModeFilters, NativeBalance, Rate, supplierTone, useTrafficRead } from "./parts";
import { supplierTypesQuery } from "./queries";
import {
  type BulkAction,
  hostOf,
  lineCounts,
  type Mode,
  modeOf,
  percentOf,
  sectionsOf,
  type Traffic,
} from "./upstream";

type Supplier = AdminSchemas["Supplier"];
type Traffics = ReturnType<typeof useTrafficRead>["traffic"];

// A balance that lasts fewer days than this is the one the page warns of (adSupNums, adPg_suppliers).
const shortDays = 5;

// 全部 (adPg_suppliers' list): every upstream account in one table of three sections, 中转站, 自定义接口 and 云厂商,
// found by name, address or group and narrowed to one way in. Rows can be picked for 同步, 测试 and 暂停接流量. The
// last day's success and share of traffic come from the monitor and this month's cost from the overview, for a
// session that may read them. The tab waits for the whole list and the traffic: a section or a column arriving later
// would push the rows (docs/frontend.md「工程要求」). A change of the filters drops what was picked, so the bar never
// acts on rows the person no longer sees. A removed account is kept only as the record its costs and the keys to
// revoke point at, so the list and its count leave it out; 已移除 at the end of the toolbar lists those instead.
export default function ChannelsTab() {
  const { t } = useTranslation();
  const list = useAllSuppliers();
  const lines = useLines();
  const { traffic, pending } = useTrafficRead();
  const [filters, setFilters] = useState<ModeFilters>({ q: "", mode: "all" });
  const [gone, setGone] = useState(false);
  const selection = useSelection(useMemo(() => ({ ...filters, gone }), [filters, gone]));
  const live = list.suppliers.filter((supplier) => supplier.status !== "removed");
  const removed = list.suppliers.length - live.length;
  const rows = gone ? list.suppliers.filter((supplier) => supplier.status === "removed") : live;
  const shown = rows.filter((supplier) => matches(supplier, lines.all, filters));
  const count = { shown: shown.length, total: rows.length };
  return (
    <Loading pending={(!list.ready && !list.query.isError) || pending}>
      {() => (
        // One block, as the board's: the page's gap does not come between the figures, the toolbar and the table.
        <div>
          {list.suppliers.length > 0 ? <Strip suppliers={live} traffic={traffic} /> : null}
          <ModeFilter
            search={t("upstream.channels.search")}
            unit={t("upstream.channels.unit.count")}
            values={filters}
            onChange={setFilters}
            count={count}
          >
            <RemovedToggle count={removed} on={gone} onChange={setGone} />
          </ModeFilter>
          <AdminCard layout="table">
            <DataState
              query={list.query}
              isEmpty={() => shown.length === 0}
              empty={
                rows.length === 0 ? (
                  <EmptyState title={t("upstream.channels.empty.title")}>
                    {t("upstream.channels.empty.body")}
                  </EmptyState>
                ) : (
                  <EmptyState title={t("upstream.channels.noMatch.title")}>
                    {t("upstream.channels.noMatch.body")}
                  </EmptyState>
                )
              }
            >
              {() => (
                <ChannelTable
                  rows={shown}
                  only={filters.mode}
                  searching={filters.q.trim() !== ""}
                  traffic={traffic}
                  selection={selection}
                />
              )}
            </DataState>
          </AdminCard>
          <Picked rows={shown} selection={selection} traffic={traffic} />
        </div>
      )}
    </Loading>
  );
}

// 已移除 N 个 at the end of the toolbar, there only while some account is removed: pressed, the table lists those.
function RemovedToggle({ count, on, onChange }: { count: number; on: boolean; onChange: (on: boolean) => void }) {
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <ActionButton size="sm" variant={on ? "sec" : "gho"} aria-pressed={on} onClick={() => onChange(!on)}>
      {t("upstream.channels.removed", { count })}
    </ActionButton>
  );
}

function matches(supplier: Supplier, lines: readonly Line[], { q, mode }: ModeFilters) {
  if (mode !== "all" && modeOf(supplier) !== mode) return false;
  const words = [
    supplier.name,
    supplier.kind,
    supplier.origin,
    ...lines.filter((l) => l.supplier.id === supplier.id).map((l) => l.group.name),
  ];
  const typed = q.trim().toLowerCase();
  return typed === "" || words.some((word) => word.toLowerCase().includes(typed));
}

// The four figures (adSupNums): the accounts by way in, this month's upstream cost, the last day's success weighted by
// traffic, and what waits in 待处理 with the most urgent of it. The cost and the success need the monitor's permission,
// and are left out without it.
function Strip({ suppliers, traffic }: { suppliers: Supplier[]; traffic: Traffics }) {
  const { t } = useTranslation();
  const format = useFormat();
  const reports = can(useSession(), "sites.manage");
  const [anchor] = useState(() => new Date());
  const since = `${targetMonth(anchor)}-01T00:00:00.000Z`;
  const month = useQuery({ ...overviewQuery(since, anchor.toISOString()), enabled: reports });
  const inbox = useQuery(inboxSummaryQuery);
  const by = (mode: Mode) => suppliers.filter((supplier) => modeOf(supplier) === mode).length;
  const rate = traffic?.overall.rate;
  const low = suppliers
    .filter((supplier) => supplier.balance_days !== undefined && supplier.balance_days < shortDays)
    .sort((a, b) => (a.balance_days ?? 0) - (b.balance_days ?? 0))[0];
  const todo = inbox.data?.total;
  const cost = month.data?.cost;
  const unknown = month.data?.unknown_cost_calls ?? 0;
  const items: (StripItem | false)[] = [
    {
      key: "count",
      label: t("upstream.channels.count"),
      value: format.number(suppliers.length),
      suffix: t("upstream.channels.unit.count"),
      note: t("upstream.channels.countNote", { relay: by("relay"), direct: by("direct"), cloud: by("cloud") }),
    },
    reports && {
      key: "cost",
      label: t("upstream.channels.cost"),
      value: cost ? <MoneyText money={cost} /> : "—",
      note: unknown > 0 ? t("upstream.channels.costUnknown", { count: unknown }) : undefined,
    },
    traffic !== undefined && {
      key: "rate",
      label: t("upstream.channels.rate"),
      value: rate === undefined ? "—" : (rate * 100).toFixed(2),
      suffix: rate === undefined ? undefined : "%",
      note: t("upstream.channels.rateNote"),
      link: <Link to="/monitor" />,
    },
    {
      key: "todo",
      label: t("upstream.channels.todo"),
      value: todo === undefined ? "—" : format.number(todo),
      suffix: todo === undefined ? undefined : t("upstream.channels.unit.todo"),
      note: low ? (
        <Text as="span" tone="warn">
          {t("upstream.channels.balanceLow", { name: low.name, days: low.balance_days })}
        </Text>
      ) : (
        todoNote(t, inbox.isError, todo)
      ),
      link: <Link to="/suppliers" search={{ tab: "inbox" }} />,
    },
  ];
  return (
    <MetricStrip
      label={t("upstream.channels.strip")}
      items={items.filter((item): item is StripItem => item !== false)}
    />
  );
}

function ChannelTable({
  rows,
  only,
  searching,
  traffic,
  selection,
}: {
  rows: Supplier[];
  only: ModeFilters["mode"];
  searching: boolean;
  traffic: Traffics;
  selection: ReturnType<typeof useSelection>;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const manage = can(useSession(), "suppliers.manage");
  const counts = useLineCounts(rows);
  const types = useQuery(supplierTypesQuery);
  const typeName = (kind: string) => types.data?.data.find((type) => type.kind === kind)?.name ?? kind;
  const sections = sectionsOf(rows, only)
    .filter((part) => !searching || part.rows.length > 0)
    .map((part) => ({
      key: part.mode,
      title: t(`upstream.mode.${part.mode}`),
      meta:
        part.rows.length > 0
          ? t("upstream.channels.sectionCount", { count: part.rows.length })
          : t("upstream.channels.sectionNone"),
      rows: part.rows,
    }));
  return (
    <DataTable
      label={t("upstream.tabs.channels")}
      sections={sections}
      rowKey={(row) => row.id}
      select={manage ? { selection, label: (row) => row.name } : undefined}
      onOpen={(row) => void navigate({ to: "/suppliers/$supplierId", params: { supplierId: row.id } })}
      columns={channelColumns(t, typeName, counts, traffic)}
    />
  );
}

// The list's columns (adSupSec): the name, the status, the lines, the balance and its days, and for a session that may
// read the monitor, the last day's success and share of traffic.
function channelColumns(
  t: TFunction<"admin">,
  typeName: (kind: string) => string,
  counts: ReturnType<typeof useLineCounts>,
  traffic: Traffics,
): ComponentProps<typeof DataTable<Supplier>>["columns"] {
  const of = (supplier: Supplier): Traffic | undefined => traffic?.ofSupplier(supplier.id);
  return [
    {
      key: "name",
      header: t("upstream.channels.col.name"),
      cell: (row) => <ChannelName supplier={row} typeName={typeName(row.kind)} />,
    },
    {
      key: "status",
      header: t("upstream.channels.col.status"),
      cell: (row) => <StatusDot tone={supplierTone[row.status]}>{t(`suppliers.state.${row.status}`)}</StatusDot>,
    },
    {
      key: "lines",
      header: t("upstream.channels.col.lines"),
      align: "end",
      from: "sm",
      cell: (row) => <LineCount lines={counts(row)} />,
    },
    {
      key: "balance",
      header: t("upstream.channels.col.balance"),
      align: "end",
      under: true,
      cell: (row) => <NativeBalance supplier={row} />,
    },
    {
      key: "days",
      header: t("upstream.channels.col.days"),
      from: "sm",
      sort: (row) => row.balance_days,
      cell: (row) => <Days days={row.balance_days} />,
    },
    ...(traffic
      ? [
          {
            key: "rate",
            header: t("upstream.channels.col.rate"),
            from: "lg" as const,
            sort: (row: Supplier) => of(row)?.rate,
            cell: (row: Supplier) => <Rate rate={of(row)?.rate} />,
          },
          {
            key: "share",
            header: t("upstream.channels.col.share"),
            align: "end" as const,
            from: "sm" as const,
            hint: t("upstream.channels.col.shareHint"),
            sort: (row: Supplier) => of(row)?.share,
            // An account takes a share of traffic while it syncs; a paused or connecting one has none to show.
            cell: (row: Supplier) =>
              row.status === "active" || row.status === "low_balance" ? percentOf(of(row)?.share) : "—",
          },
        ]
      : []),
  ];
}

// Each account's lines as the list counts them (lineCounts), from the details the lines were read from (the same
// queries, already in hand); unknown while an account's detail is read or when it could not be.
function useLineCounts(rows: readonly Supplier[]) {
  const details = useQueries({ queries: rows.map((supplier) => supplierQuery(supplier.id)) });
  const byId = new Map(
    details.flatMap((detail) => (detail.data ? [[detail.data.supplier.id, detail.data] as const] : [])),
  );
  return (supplier: Supplier) => lineCounts(byId.get(supplier.id));
}

// The line under 要处理 when no balance runs short: only the server's own zero says there is nothing to do.
function todoNote(t: TFunction<"admin">, failed: boolean, todo: number | undefined) {
  if (failed) return t("upstream.channels.todoFailed");
  if (todo === undefined) return undefined;
  return todo > 0 ? t("upstream.channels.todoNote") : t("upstream.channels.todoNone");
}

// An account's name beside the square of its first letter, and under it what it runs on (a relay's system, a custom
// API's format, a cloud's vendor when the name does not say it already) and its address's host, as the design's list.
function ChannelName({ supplier, typeName }: { supplier: Supplier; typeName: string }) {
  const { t } = useTranslation();
  const mode = modeOf(supplier);
  const runs =
    mode === "relay"
      ? typeName
      : supplier.api_format
        ? t(`upstream.addDialog.formats.${supplier.api_format}`)
        : supplier.name.toLowerCase().includes(typeName.toLowerCase())
          ? ""
          : typeName;
  return (
    <Named
      name={supplier.name}
      lead={<Initial name={supplier.name} />}
      sub={
        <Text as="span" size="sm" tone="muted" lines={2} title={supplier.origin}>
          {runs ? `${runs} ` : null}
          <Mono>{hostOf(supplier.origin)}</Mono>
        </Text>
      }
    />
  );
}

// The lines in use over all of them, the total muted, as the board's; unknown while the account's detail is read.
function LineCount({ lines }: { lines: { inUse: number; all: number } | undefined }) {
  if (!lines) return "—";
  return (
    <>
      {lines.inUse}
      <Text as="span" tone="muted">{` / ${lines.all}`}</Text>
    </>
  );
}

function Days({ days }: { days: number | undefined }) {
  const { t } = useTranslation();
  if (days === undefined) return <>{"—"}</>;
  const text = t("upstream.channels.days", { count: days });
  return days < shortDays ? (
    <Text as="span" tone="warn">
      {text}
    </Text>
  ) : (
    text
  );
}

// The bar under the table while accounts are picked (adBulk): 同步, 测试 and 暂停接流量, each opening its dialog over the
// picked accounts the table shows that it applies to, or saying in a toast that it applies to none of them. A session
// that may not change upstreams has no bar. Once a change is done, only the accounts the server turned down stay
// picked.
function Picked({
  rows,
  selection,
  traffic,
}: {
  rows: readonly Supplier[];
  selection: ReturnType<typeof useSelection>;
  traffic: Traffics;
}) {
  const { t } = useTranslation();
  const manage = can(useSession(), "suppliers.manage");
  const counts = useLineCounts(rows);
  const [open, setOpen] = useState<BulkAction | null>(null);
  if (!manage) return null;
  const picked = rows.filter((supplier) => selection.keys.has(supplier.id));
  const start = (action: BulkAction) =>
    targetsOf(action, picked).length > 0 ? setOpen(action) : say(t(`upstream.bulk.${action}.none`), { kind: "bad" });
  return (
    <>
      <SelectionBar selection={selection} unit={t("upstream.bulk.unit")}>
        {(["sync", "test", "pause"] as const).map((action) => (
          <ActionButton key={action} variant="sec" size="sm" onClick={() => start(action)}>
            {t(`upstream.bulk.${action}.button`)}
          </ActionButton>
        ))}
        <ActionButton variant="dan" size="sm" onClick={() => start("remove")}>
          {t("upstream.bulk.remove.button")}
        </ActionButton>
      </SelectionBar>
      {open ? (
        <BulkDialog
          action={open}
          picked={picked}
          linesOf={(supplier) => counts(supplier)?.inUse}
          traffic={traffic}
          onDone={keepPicked(selection)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
