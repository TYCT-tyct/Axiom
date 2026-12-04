import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import {
  ActionButton,
  Card,
  DataState,
  DataTable,
  EmptyState,
  Loading,
  SegmentedControl,
  SelectionBar,
  StatusDot,
  Text,
  useSelection,
} from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog } from "../change";
import { useEveryPage } from "../every-page";
import { Code } from "../parts";
import type { SupplierView } from "../queries";
import { say } from "../toasts";
import { type Plan, planOf, runPlan } from "./bulk";
import { EndpointEnabledDialog } from "./dialogs";
import { FamilyDialog } from "./intake-dialogs";
import { MapDialog, type Unmatched } from "./map-dialog";
import { supplierModelsQuery } from "./queries";
import { type ModelState, modelState, modelStates } from "./supplier-account";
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
} as const satisfies Record<ModelState, ComponentProps<typeof StatusDot>["tone"]>;

const nameKey = (row: Pick<Name, "group_id" | "upstream_name">) => `${row.group_id}/${row.upstream_name}`;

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
export function ModelNames({ detail, manage }: { detail: SupplierView; manage: boolean }) {
  const { t } = useTranslation();
  const id = detail.supplier.id;
  const reads = [usePile(id, "review"), usePile(id, "listed"), usePile(id, "known"), usePile(id, "outdated")];
  const [only, setOnly] = useState<"all" | ModelState>("all");
  const selection = useSelection(only);
  const failed = reads.find((read) => read.isError);
  const reading = reads.some((read) => read.isPending || read.hasNextPage);
  const endpoints = new Map((detail.endpoints ?? []).map((one) => [one.id, one] as const));
  const rows: Row[] = reads
    .flatMap((read) => read.data?.pages.flatMap((page) => page.data) ?? [])
    .map((row) => ({ ...row, state: modelState(row, endpoints) }));
  const shown = only === "all" ? rows : rows.filter((row) => row.state === only);
  if (failed) return <DataState query={failed}>{() => null}</DataState>;
  return (
    <Loading pending={reading}>
      {() => (
        <Card
          layout="flush"
          title={t("upstream.names.title")}
          actions={
            <Text as="span" size="sm" tone="faint" numeric>
              {t("upstream.names.count", { shown: shown.length, all: rows.length })}
            </Text>
          }
        >
          <SegmentedControl
            label={t("upstream.names.filter")}
            value={only}
            options={(["all", ...modelStates] as const).map((value) => ({
              value,
              label: t(`upstream.names.states.${value}`),
            }))}
            onChange={setOnly}
          />
          {shown.length === 0 ? (
            <EmptyState compact title={t(rows.length === 0 ? "upstream.names.none" : "upstream.names.noneOfState")} />
          ) : (
            <NameTable detail={detail} rows={shown} manage={manage} selection={selection} endpoints={endpoints} />
          )}
          {manage ? <NamesPicked detail={detail} rows={rows} selection={selection} endpoints={endpoints} /> : null}
        </Card>
      )}
    </Loading>
  );
}

type Open = { kind: "route"; endpoint: Endpoint } | { kind: "list"; row: Row } | { kind: "map"; unmatched: Unmatched };

function NameTable({
  detail,
  rows,
  manage,
  selection,
  endpoints,
}: {
  detail: SupplierView;
  rows: Row[];
  manage: boolean;
  selection: ReturnType<typeof useSelection>;
  endpoints: ReadonlyMap<string, Endpoint>;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open | null>(null);
  const { supplier, groups } = detail;
  const groupName = (id: string) => groups.find((group) => group.id === id)?.name ?? "—";
  const show = (row: Row) =>
    row.endpoint_id
      ? void navigate({
          to: "/suppliers/$supplierId",
          params: { supplierId: supplier.id },
          search: { tab: "models", endpoint: row.endpoint_id },
        })
      : undefined;
  const act = (row: Row) =>
    manage ? actionOf(t, row, { supplierId: supplier.id, endpoints, groupName }, setOpen) : null;
  return (
    <>
      <DataTable
        label={t("upstream.names.title")}
        rows={rows}
        rowKey={nameKey}
        onOpen={show}
        select={manage ? { selection, label: (row) => row.upstream_name } : undefined}
        columns={nameColumns(t, modeOf(supplier) === "relay", groupName, act)}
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

// The names table's columns: the upstream's name, the catalog's model it is (none until it is matched), its group on a
// relay, its state and its button.
function nameColumns(
  t: T,
  relay: boolean,
  groupName: (id: string) => string,
  act: (row: Row) => ReactNode,
): ComponentProps<typeof DataTable<Row>>["columns"] {
  return [
    { key: "name", header: t("upstream.names.col.name"), cell: (row) => <Code>{row.upstream_name}</Code> },
    { key: "model", header: t("upstream.names.col.model"), from: "md", cell: (row) => row.model_slug ?? "—" },
    ...(relay
      ? [
          {
            key: "group",
            header: t("upstream.names.col.group"),
            from: "lg" as const,
            cell: (row: Row) => groupName(row.group_id),
          },
        ]
      : []),
    {
      key: "state",
      header: t("upstream.names.col.state"),
      cell: (row) => <StatusDot tone={tones[row.state]}>{t(`upstream.names.states.${row.state}`)}</StatusDot>,
    },
    { key: "act", header: t("upstream.names.col.act"), cell: act },
  ];
}

// The one button of a name's state: 看路由, 加进路由 (its endpoint switched on), 上架, 对应到模型; an old version has none.
function actionOf(
  t: T,
  row: Row,
  {
    supplierId,
    endpoints,
    groupName,
  }: { supplierId: string; endpoints: ReadonlyMap<string, Endpoint>; groupName: (id: string) => string },
  open: (open: Open) => void,
) {
  const endpoint = row.endpoint_id ? endpoints.get(row.endpoint_id) : undefined;
  switch (row.state) {
    case "inRoute":
      return (
        <ActionButton size="sm" variant="gho" asChild>
          <Link to="/routing">{t("upstream.names.act.inRoute")}</Link>
        </ActionButton>
      );
    case "listedOff":
      return endpoint ? (
        <ActionButton size="sm" onClick={() => open({ kind: "route", endpoint })}>
          {t("upstream.names.act.listedOff")}
        </ActionButton>
      ) : null;
    case "unlisted":
      return row.model_id ? (
        <ActionButton size="sm" onClick={() => open({ kind: "list", row })}>
          {t("upstream.names.act.unlisted")}
        </ActionButton>
      ) : null;
    case "unmatched":
      return (
        <ActionButton
          size="sm"
          onClick={() =>
            open({
              kind: "map",
              unmatched: {
                supplierId,
                groupId: row.group_id,
                group: groupName(row.group_id),
                upstreamName: row.upstream_name,
                closest: row.suggested_model_slug,
              },
            })
          }
        >
          {t("upstream.names.act.unmatched")}
        </ActionButton>
      );
    default:
      return null;
  }
}

// The bar while names are picked: 加进路由 switches on the endpoints of the picked names on sale but not in routing,
// and 上架 puts the models of the picked names not on sale on sale, each once.
function NamesPicked({
  detail,
  rows,
  selection,
  endpoints,
}: {
  detail: SupplierView;
  rows: Row[];
  selection: ReturnType<typeof useSelection>;
  endpoints: ReadonlyMap<string, Endpoint>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"route" | "list" | null>(null);
  const picked = rows.filter((row) => selection.keys.has(nameKey(row)));
  const routable = picked.flatMap((row) => {
    const endpoint = row.state === "listedOff" && row.endpoint_id ? endpoints.get(row.endpoint_id) : undefined;
    return endpoint ? [endpoint] : [];
  });
  const models = [
    ...new Set(picked.flatMap((row) => (row.state === "unlisted" && row.model_id ? [row.model_id] : []))),
  ];
  const start = (to: "route" | "list") =>
    (to === "route" ? routable : models).length > 0
      ? setOpen(to)
      : say(t(`upstream.names.bulk.${to}None`), { kind: "bad" });
  const done = () => selection.clear();
  return (
    <>
      <SelectionBar selection={selection} unit={t("upstream.names.unit")}>
        <ActionButton variant="sec" size="sm" onClick={() => start("route")}>
          {t("upstream.names.bulk.route")}
        </ActionButton>
        <ActionButton variant="sec" size="sm" onClick={() => start("list")}>
          {t("upstream.names.bulk.list")}
        </ActionButton>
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
  const said = (plan: Plan<Endpoint, unknown>) => {
    onDone();
    const words = t("upstream.names.bulk.routed", { count: plan.answers.size });
    const refused = endpoints
      .filter((one) => plan.refused.has(one.id))
      .map((one) => t("upstream.bulk.why", { name: one.upstream_name, why: errors.message(plan.refused.get(one.id)) }));
    if (refused.length === 0) return words;
    return `${words}${t("upstream.bulk.sep.sentence")}${t("upstream.bulk.refused", { names: refused.join("、") })}`;
  };
  return (
    <ChangeDialog
      operation={`endpoints-on:${endpoints.map((one) => one.id).join(",")}`}
      title={t("upstream.names.bulk.routeTitle", { count: endpoints.length })}
      intro={<p>{endpoints.map((one) => one.upstream_name).join("、")}</p>}
      action={t("upstream.names.bulk.route")}
      read={() => planOf<Endpoint>(endpoints)}
      send={(plan, { reason }) =>
        runPlan(
          plan,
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
      onClose={onClose}
    />
  );
}
