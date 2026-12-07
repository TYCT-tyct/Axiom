import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { AdminCard, AdminSegment, DataTable } from "@axiom/boards/ds";
import {
  ActionButton,
  boardMedia,
  DataState,
  EmptyState,
  Loading,
  SelectionBar,
  StatusDot,
  Text,
  TextLink,
  useBoardMedia,
  useSelection,
} from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { explainStopped, type Plan, planOf, runPlan } from "../bulk-run";
import { ChangeDialog } from "../change";
import { useEveryPage } from "../every-page";
import { Price } from "../models/schedule-price";
import { Code } from "../parts";
import type { SupplierView } from "../queries";
import { say } from "../toasts";
import { EndpointEnabledDialog } from "./dialogs";
import { FamilyDialog } from "./intake-dialogs";
import { MapDialog, type Unmatched } from "./map-dialog";
import { endpointCostQuery, supplierModelsQuery } from "./queries";
import { accountNames, type ModelState, modelStates, nameKey } from "./supplier-account";
import { modeOf } from "./upstream";

type Name = AdminSchemas["SupplierModel"];
type Endpoint = AdminSchemas["SupplierEndpoint"];
type Row = Name & { state: ModelState };
type T = TFunction<"admin">;

const tones = {
  inRoute: "ok",
  listedOff: "warn",
  unlisted: "neutral",
  unmatched: "warn",
  outdated: "neutral",
  withdrawn: "neutral",
} as const satisfies Record<ModelState, ComponentProps<typeof StatusDot>["tone"]>;

// What a group goes by on this page: its code name once it has one, as its endpoints' tests name it.
export function groupLabel(groups: readonly AdminSchemas["SupplierGroup"][], id: string) {
  const group = groups.find((one) => one.id === id);
  return group?.codename ?? group?.name ?? "—";
}

// A name as a tick, a dialog or a toast says it: on a relay with its group, as two groups may list the same name.
const labelOf = (row: Pick<Name, "group_id" | "upstream_name">, relay: boolean, groupName: (id: string) => string) =>
  relay ? `${row.upstream_name} · ${groupName(row.group_id)}` : row.upstream_name;

// What the session may do on this page, by the permission each write needs: 加进路由, 对应到模型 and switching an
// endpoint are the account's (suppliers.manage); 上架 is the catalog's (catalog.manage).
export type NameRights = { suppliers: boolean; catalog: boolean };

// The most models one 上架 sends (putModelsOnSale's models, maxItems 200).
const listingCap = 200;

// Every name of one pile, every page of it.
function usePile(supplierId: string, pile: AdminSchemas["SupplierModelPile"]) {
  const query = useInfiniteQuery(supplierModelsQuery(supplierId, pile));
  useEveryPage(query);
  return query;
}

// 模型 (上游的模型): every name the account's groups list, in one table, each in one of five states with the one
// button that moves it on, filtered by state; picked names are put on sale or added to routing together. The four
// piles are read whole before the table shows: a count of a list read in part would not be the count, and a pile that
// fails shows its error, with its retry. The design's 检查上游变化 and 忽略 have no operation and are not offered.
export function ModelNames({ detail, rights }: { detail: SupplierView; rights: NameRights }) {
  const { t } = useTranslation();
  const id = detail.supplier.id;
  const reads = [usePile(id, "review"), usePile(id, "listed"), usePile(id, "known"), usePile(id, "outdated")];
  const [only, setOnly] = useState<"all" | ModelState>("all");
  const selection = useSelection(only);
  const failed = reads.find((read) => read.isError);
  const reading = reads.some((read) => read.isPending || read.hasNextPage);
  const endpoints = new Map((detail.endpoints ?? []).map((one) => [one.id, one] as const));
  const names = reads.flatMap((read) => read.data?.pages.flatMap((page) => page.data) ?? []);
  const rows: Row[] = accountNames(names, detail.endpoints ?? []);
  const picking = rights.suppliers || rights.catalog;
  const shown = only === "all" ? rows : rows.filter((row) => row.state === only);
  if (failed) return <DataState query={failed}>{() => null}</DataState>;
  return (
    <Loading pending={reading}>
      {() => (
        <AdminCard
          layout="table"
          title={t("upstream.names.title")}
          actions={
            <Text as="span" size="sm" tone="faint" numeric>
              {t("upstream.names.count", { shown: shown.length, all: rows.length })}
            </Text>
          }
        >
          <AdminSegment
            label={t("upstream.names.filter")}
            value={only}
            options={(["all", ...modelStates] as const).map((value) => ({
              value,
              label: `${t(value === "listedOff" ? "upstream.names.onSale" : `upstream.names.states.${value}`)} ${value === "all" ? rows.length : rows.filter((row) => row.state === value).length}`,
            }))}
            onChange={setOnly}
          />
          {shown.length === 0 ? (
            <EmptyState compact title={t(rows.length === 0 ? "upstream.names.none" : "upstream.names.noneOfState")} />
          ) : (
            <NameTable detail={detail} rows={shown} rights={rights} selection={selection} endpoints={endpoints} />
          )}
          {picking ? (
            <NamesPicked detail={detail} rows={rows} rights={rights} selection={selection} endpoints={endpoints} />
          ) : null}
        </AdminCard>
      )}
    </Loading>
  );
}

// What the names table and its bar are given: the account, the names listed, what the session may do, what is picked,
// and the account's endpoints by ID.
type NamesProps = {
  detail: SupplierView;
  rows: Row[];
  rights: NameRights;
  selection: ReturnType<typeof useSelection>;
  endpoints: ReadonlyMap<string, Endpoint>;
};

type Open = { kind: "route"; endpoint: Endpoint } | { kind: "list"; row: Row } | { kind: "map"; unmatched: Unmatched };

const desktop = boardMedia("(min-width: 1100px)");

function NameTable({ detail, rows, rights, selection, endpoints }: NamesProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open | null>(null);
  const { supplier, groups } = detail;
  const groupName = (id: string) => groupLabel(groups, id);
  const show = (row: Row) =>
    row.endpoint_id
      ? void navigate({
          to: "/suppliers/$supplierId",
          params: { supplierId: supplier.id },
          search: { tab: "models", endpoint: row.endpoint_id },
        })
      : undefined;
  const relay = modeOf(supplier) === "relay";
  const wide = useBoardMedia(desktop);
  const act = (row: Row) => actionOf(t, row, { supplierId: supplier.id, endpoints, groupName, rights, show }, setOpen);
  return (
    <>
      <DataTable
        label={t("upstream.names.title")}
        rows={rows}
        rowKey={nameKey}
        onOpen={show}
        select={
          rights.suppliers || rights.catalog ? { selection, label: (row) => labelOf(row, relay, groupName) } : undefined
        }
        columns={nameColumns(t, relay ? (wide ? "column" : "inline") : undefined, groupName, act, supplier.id)}
      />
      {open?.kind === "route" ? (
        <EndpointEnabledDialog
          supplier={supplier}
          endpoint={open.endpoint}
          group={groupName(open.endpoint.group_id)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === "list" && open.row.model_id ? (
        <FamilyDialog
          supplier={supplier}
          family={open.row.model_slug ?? open.row.upstream_name}
          models={[open.row.model_id]}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === "map" ? <MapDialog unmatched={open.unmatched} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

// A conditional rate cannot stand for an unconditional input or output price.
function EndpointPrice({ supplierId, endpointId }: { supplierId: string; endpointId: string }) {
  const { data } = useQuery(endpointCostQuery(supplierId, endpointId));
  if (data?.cost_state !== "known") return "—";
  const rates: AdminSchemas["Rates"] = {};
  for (const line of data.lines) {
    if (
      (line.item === "input" || line.item === "output") &&
      line.unit === "token" &&
      line.above === undefined &&
      (!line.service_tier || line.service_tier === "standard")
    )
      rates[line.item] = line.price;
  }
  return <Price compact schedule={{ v: 1, currency: data.settlement_currency, rates }} />;
}

function nameColumns(
  t: T,
  group: "column" | "inline" | undefined,
  groupName: (id: string) => string,
  act: (row: Row) => ReactNode,
  supplierId: string,
): ComponentProps<typeof DataTable<Row>>["columns"] {
  return [
    {
      key: "name",
      header: t("upstream.names.col.name"),
      cell: (row) => (
        <>
          <Code>{row.upstream_name}</Code>
          {group === "inline" && (
            <Text size="sm" tone="muted">
              {groupName(row.group_id)}
            </Text>
          )}
        </>
      ),
    },
    { key: "model", header: t("upstream.names.col.model"), from: "md", cell: (row) => row.model_slug ?? "—" },
    ...(group === "column"
      ? [
          {
            key: "group",
            header: t("upstream.groups.col.name"),
            cell: (row: Row) => groupName(row.group_id),
          },
        ]
      : []),
    {
      key: "cost",
      header: t("upstream.names.col.cost"),
      from: "lg",
      align: "end",
      cell: (row) => (row.endpoint_id ? <EndpointPrice supplierId={supplierId} endpointId={row.endpoint_id} /> : "—"),
    },
    {
      key: "state",
      header: t("upstream.names.col.state"),
      cell: (row) => <StatusDot tone={tones[row.state]}>{t(`upstream.names.states.${row.state}`)}</StatusDot>,
    },
    { key: "act", header: "", cell: act },
  ];
}

type Context = {
  supplierId: string;
  endpoints: ReadonlyMap<string, Endpoint>;
  groupName: (id: string) => string;
  rights: NameRights;
  show: (row: Row) => void;
};
type Move = { label: "listedOff" | "withdrawn" | "unlisted" | "unmatched" | "cost"; next: Open | "show" };

// What a name's button does, when the session may do it: 加进路由 (its endpoint switched on), 停用 a withdrawn one,
// 上架, 对应到模型, or for one switched on whose cost is not known, 看成本 in its drawer. In routing and old versions
// have none here.
function moveOf(row: Row, context: Context): Move | undefined {
  if (row.state === "listedOff" || row.state === "withdrawn") return endpointMove(row, context);
  if (row.state === "unlisted") {
    return row.model_id && context.rights.catalog ? { label: "unlisted", next: { kind: "list", row } } : undefined;
  }
  return row.state === "unmatched" && context.rights.suppliers ? mapMove(row, context) : undefined;
}

// A name with an endpoint: one switched off is added to routing; one switched on whose cost is not known shows its
// drawer; a withdrawn one switched on can be switched off.
function endpointMove(row: Row, { endpoints, rights }: Context): Move | undefined {
  const endpoint = row.endpoint_id ? endpoints.get(row.endpoint_id) : undefined;
  if (row.state === "listedOff" && endpoint?.enabled) return { label: "cost", next: "show" };
  if (!endpoint || !rights.suppliers) return undefined;
  if (row.state === "withdrawn")
    return endpoint.enabled ? { label: "withdrawn", next: { kind: "route", endpoint } } : undefined;
  return { label: "listedOff", next: { kind: "route", endpoint } };
}

// A name no model matches, mapped to one (mapSupplierModel).
function mapMove(row: Row, { supplierId, groupName }: Context): Move {
  return {
    label: "unmatched",
    next: {
      kind: "map",
      unmatched: {
        supplierId,
        groupId: row.group_id,
        group: groupName(row.group_id),
        upstreamName: row.upstream_name,
        closest: row.suggested_model_slug,
      },
    },
  };
}

// The one button of a name's state: 看路由 for one in routing, or its move (moveOf).
function actionOf(t: T, row: Row, context: Context, open: (open: Open) => void) {
  if (row.state === "inRoute") {
    return (
      <TextLink>
        <Link to="/routing">{t("upstream.names.act.inRoute")}</Link>
      </TextLink>
    );
  }
  const move = moveOf(row, context);
  if (!move) return null;
  const { next } = move;
  return (
    <ActionButton size="sm" onClick={() => (next === "show" ? context.show(row) : open(next))}>
      {t(`upstream.names.act.${move.label}`)}
    </ActionButton>
  );
}

// The bar while names are picked: 加进路由 switches on the endpoints of the picked names on sale but not in routing,
// and 上架 puts the models of the picked names not on sale on sale, each once and at most listingCap at a time; each
// button only for a session that may do it.
function NamesPicked({ detail, rows, rights, selection, endpoints }: NamesProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"route" | "list" | null>(null);
  const picked = rows.filter((row) => selection.keys.has(nameKey(row)));
  const routable = picked.flatMap((row) => {
    const endpoint = row.state === "listedOff" && row.endpoint_id ? endpoints.get(row.endpoint_id) : undefined;
    return endpoint && !endpoint.enabled ? [endpoint] : [];
  });
  const models = [
    ...new Set(picked.flatMap((row) => (row.state === "unlisted" && row.model_id ? [row.model_id] : []))),
  ];
  const start = (to: "route" | "list") => {
    if ((to === "route" ? routable : models).length === 0) say(t(`upstream.names.bulk.${to}None`), { kind: "bad" });
    else if (to === "list" && models.length > listingCap)
      say(t("upstream.names.bulk.listCap", { cap: listingCap }), { kind: "bad" });
    else setOpen(to);
  };
  const done = () => selection.clear();
  return (
    <>
      <SelectionBar selection={selection} unit={t("upstream.names.unit")}>
        {rights.suppliers ? (
          <ActionButton variant="sec" size="sm" onClick={() => start("route")}>
            {t("upstream.names.bulk.route")}
          </ActionButton>
        ) : null}
        {rights.catalog ? (
          <ActionButton variant="sec" size="sm" onClick={() => start("list")}>
            {t("upstream.names.bulk.list")}
          </ActionButton>
        ) : null}
      </SelectionBar>
      {open === "route" ? (
        <RouteDialog detail={detail} endpoints={routable} onDone={done} onClose={() => setOpen(null)} />
      ) : null}
      {open === "list" ? (
        <FamilyDialog
          supplier={detail.supplier}
          family={t("upstream.names.bulk.picked", { count: models.length })}
          models={models}
          onClose={() => {
            setOpen(null);
            done();
          }}
        />
      ) : null}
    </>
  );
}

// 加进路由 for several names: each endpoint switched on, one request each; one the server turns down is named with why.
function RouteDialog({
  detail,
  endpoints: given,
  onDone,
  onClose,
}: {
  detail: SupplierView;
  endpoints: Endpoint[];
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  const [endpoints] = useState(given);
  // The plan is made once, so a send again after a refusal that stopped it keeps its keys and does only the rest.
  const [plan] = useState(() => planOf<Endpoint>(endpoints));
  const relay = modeOf(detail.supplier) === "relay";
  const groupName = (id: string) => groupLabel(detail.groups, id);
  const nameOf = (one: Endpoint) => labelOf(one, relay, groupName);
  const said = (plan: Plan<Endpoint, unknown>, replayed: boolean) => {
    onDone();
    const words = replayed ? t("change.replayedToast") : t("upstream.names.bulk.routed", { count: plan.answers.size });
    const refused = endpoints
      .filter((one) => plan.refused.has(one.id))
      .map((one) => t("upstream.bulk.why", { name: nameOf(one), why: errors.message(plan.refused.get(one.id)) }));
    if (refused.length === 0) return words;
    return `${words}${t("upstream.bulk.sep.sentence")}${t("upstream.bulk.refused", { names: refused.join("、") })}`;
  };
  return (
    <ChangeDialog
      operation={`endpoints-on:${endpoints.map((one) => one.id).join(",")}`}
      title={t("upstream.names.bulk.routeTitle", { count: endpoints.length })}
      intro={<p>{endpoints.map(nameOf).join("、")}</p>}
      action={t("upstream.names.bulk.route")}
      read={() => plan}
      explain={(error) => explainStopped<Endpoint>(t, error, nameOf, errors.message)}
      send={(sent, { reason }) =>
        runPlan(
          sent,
          (one) => one.id,
          (one, key) =>
            unwrapChange(
              adminApi.PUT("/api/admin/v1/suppliers/{supplier_id}/endpoints/{endpoint_id}/enabled", {
                params: {
                  path: { supplier_id: detail.supplier.id, endpoint_id: one.id },
                  header: { "Idempotency-Key": key },
                },
                body: { enabled: true, reason },
              }),
            ),
        )
      }
      done={() => null}
      toast={said}
      tellsReplay
      onClose={onClose}
    />
  );
}
