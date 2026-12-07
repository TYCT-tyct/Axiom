import { type AdminSchemas, ApiError } from "@axiom/api";
import { can, RulesSummary, systemPreset, useSession } from "@axiom/app";
import { AdminCard, DataTable, TableToolbar } from "@axiom/boards/ds";
import { ActionButton, DataState, EmptyState, Reminder, Text } from "@axiom/ui";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Lines, useLines } from "../lines";
import { Code, Named } from "../parts";
import { PresetDialog } from "../preset-dialogs";
import { accountQuery, layerDefaultQuery, layerPresetsQuery, type PresetLayer } from "../queries";
import { SuspendedNotice, usePresetsHold } from "../routing-suspension";
import { orderOf } from "./line-order";
import s from "./order-chips.module.css";
import { PresetDrawer } from "./preset-drawer";
import { PresetKeys } from "./preset-keys";

type Preset = AdminSchemas["RoutingPreset"];
type Row = { preset: Preset; layer: PresetLayer };
type Scope = "all" | "platform" | "site";

// PresetsTab lists the two layers above the accounts in one table, the platform's presets and those of the site the
// admin's account is of (the admin has no list of sites): a preset opens in a drawer, which the address names
// (`?preset=`). A node of a release before these operations answers 404, which is said, not shown as a missing page.
export function PresetsTab({ selected }: { selected: string | undefined }) {
  const { t } = useTranslation();
  const owner = useQuery(accountQuery(useSession().account));
  const platform = useQuery(layerPresetsQuery({ scope: "platform" }));
  if (platform.error instanceof ApiError && platform.error.status === 404) {
    return (
      <AdminCard title={t("routingPresets.unavailableTitle")}>
        <Text tone="muted">{t("routingPresets.unavailableBody")}</Text>
      </AdminCard>
    );
  }
  return (
    <>
      <SuspendedNotice />
      <DataState query={owner}>
        {(account) => (
          <Presets
            platform={platform}
            siteId={account.site_id}
            currency={account.balance.balance.currency}
            selected={selected}
          />
        )}
      </DataState>
    </>
  );
}

// The two layers' presets as one list. The table is of both: it waits for both, and fails with either.
function bothLayers(
  platform: UseQueryResult<AdminSchemas["RoutingPresetList"]>,
  site: UseQueryResult<AdminSchemas["RoutingPresetList"]>,
  siteLayer: PresetLayer,
) {
  const rows: Row[] = [
    ...(platform.data?.data ?? []).map((preset) => ({ preset, layer: { scope: "platform" } as PresetLayer })),
    ...(site.data?.data ?? []).map((preset) => ({ preset, layer: siteLayer })),
  ];
  const both = {
    status: platform.isError || site.isError ? "error" : platform.isSuccess && site.isSuccess ? "success" : "pending",
    data: rows,
    error: platform.error ?? site.error,
    errorUpdatedAt: Math.max(platform.errorUpdatedAt, site.errorUpdatedAt),
    refetch: () => Promise.all([platform.refetch(), site.refetch()]),
  } as const;
  return { rows, both };
}

function filterPresets(rows: Row[], scope: Scope, typed: string) {
  const matches = (row: Row) =>
    [row.preset.name, row.preset.slug].some((word) => word.toLowerCase().includes(typed.trim().toLowerCase()));
  return rows.filter((row) => (scope === "all" || row.layer.scope === scope) && matches(row));
}

function useSitePresets(platform: UseQueryResult<AdminSchemas["RoutingPresetList"]>, siteId: AdminSchemas["SiteId"]) {
  const siteLayer: PresetLayer = { scope: "site", siteId };
  const site = useQuery(layerPresetsQuery(siteLayer));
  const platformDefault = useQuery(layerDefaultQuery({ scope: "platform" })).data?.preset_id;
  const siteDefault = useQuery(layerDefaultQuery(siteLayer)).data?.preset_id;
  const { rows, both } = bothLayers(platform, site, siteLayer);
  const defaultOf = (row: Row) => (row.layer.scope === "site" ? siteDefault : platformDefault) === row.preset.id;
  return { siteLayer, rows, both, defaultOf };
}

function Presets({
  platform,
  siteId,
  currency,
  selected,
}: {
  platform: UseQueryResult<AdminSchemas["RoutingPresetList"]>;
  siteId: AdminSchemas["SiteId"];
  currency: string;
  selected: string | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const manage = can(useSession(), "sites.manage");
  const lines = useLines();
  const { siteLayer, rows, both, defaultOf } = useSitePresets(platform, siteId);
  const [scope, setScope] = useState<Scope>("all");
  const [creating, setCreating] = useState<PresetLayer>();
  const [typed, setTyped] = useState("");
  const shown = filterPresets(rows, scope, typed);
  const open = (id: string | undefined, replace = false) =>
    void navigate({ to: "/routing", search: { tab: "presets", preset: id }, replace });
  const index = shown.findIndex((row) => row.preset.id === selected);
  const chosen = shown[index];
  return (
    <>
      <Toolbar
        scope={scope}
        onScope={setScope}
        typed={typed}
        onType={setTyped}
        count={both.status === "success" ? { shown: shown.length, total: rows.length } : undefined}
        onCreate={manage ? () => setCreating(scope === "platform" ? { scope: "platform" } : siteLayer) : undefined}
      />
      <AdminCard layout="table">
        <DataState
          query={both}
          isEmpty={() => shown.length === 0}
          empty={<EmptyState title={t("routingPresets.empty")} />}
        >
          {() => <PresetsTable rows={shown} lines={lines} defaultOf={defaultOf} onOpen={(id) => open(id)} />}
        </DataState>
      </AdminCard>
      {creating ? (
        <PresetDialog
          layer={creating}
          chooseLayer={(scope) => setCreating(scope === "platform" ? { scope } : siteLayer)}
          currency={currency}
          onClose={() => setCreating(undefined)}
        />
      ) : null}
      {chosen ? (
        <PresetDrawer
          preset={chosen.preset}
          layer={chosen.layer}
          currency={currency}
          siteId={siteId}
          lines={lines}
          manage={manage}
          index={index}
          count={shown.length}
          onStep={(by) => open(shown[index + by]?.preset.id, true)}
          onClose={() => open(undefined)}
        />
      ) : null}
    </>
  );
}

// What the preset says of where requests go: its line order as the board draws it (a chip for each line, an arrow
// between), when it has one, else what its rules keep.
function Order({ row, lines }: { row: Row; lines: Lines }) {
  const { t } = useTranslation();
  const order = orderOf(row.preset.rules);
  if (order.length === 0) {
    return <RulesSummary summary={row.preset.summary} />;
  }
  return (
    <>
      <span className={s.order}>
        {order.map((code, at) => (
          <span key={code} className={s.step}>
            {at > 0 ? <span aria-hidden="true">{t("routingPresets.arrow")}</span> : null}
            <span className={s.chip}>{lines.byCodename.get(code)?.name ?? code}</span>
          </span>
        ))}
      </span>
      <RulesSummary summary={row.preset.summary} />
    </>
  );
}

function Toolbar({
  scope,
  onScope,
  typed,
  onType,
  count,
  onCreate,
}: {
  scope: Scope;
  onScope: (scope: Scope) => void;
  typed: string;
  onType: (typed: string) => void;
  count: { shown: number; total: number } | undefined;
  onCreate: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const hold = usePresetsHold();
  return (
    <TableToolbar<Scope>
      label={t("routingPresets.title")}
      search={{ label: t("routingPresets.search"), value: typed, onChange: onType }}
      filter={{
        label: t("routingPresets.scope.label"),
        value: scope,
        options: [
          { value: "all", label: t("routingPresets.scope.all") },
          { value: "platform", label: t("routingPresets.scope.platform") },
          { value: "site", label: t("routingPresets.scope.site") },
        ],
        onChange: onScope,
      }}
      count={count}
      unit={t("routingPresets.unit")}
    >
      {onCreate ? (
        <ActionButton variant="pri" icon="plus" onClick={onCreate} {...hold}>
          {t("routingPresets.newPreset")}
        </ActionButton>
      ) : null}
    </TableToolbar>
  );
}

// A preset's name with what sets it apart (the system's, a default, disabled), and under it its slug and currency, as
// the board's two lines. The row opens the preset.
function PresetName({ row, isDefault }: { row: Row; isDefault: boolean }) {
  const { t } = useTranslation();
  return (
    <Named
      name={row.preset.name}
      lead={null}
      tags={
        <>
          {row.preset.id === systemPreset ? (
            <Text as="span" size="sm" tone="faint">
              {t("routingPresets.system")}
            </Text>
          ) : null}
          {isDefault ? <Reminder kind={row.layer.scope === "platform" ? "platformDefault" : "default"} /> : null}
          {row.preset.disabled ? <Reminder kind="disabled" /> : null}
        </>
      }
      sub={
        <>
          <Code>{row.preset.slug}</Code>
          {row.preset.currency ? `　${row.preset.currency}` : ""}
        </>
      }
    />
  );
}

function PresetsTable({
  rows,
  lines,
  defaultOf,
  onOpen,
}: {
  rows: readonly Row[];
  lines: Lines;
  defaultOf: (row: Row) => boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <DataTable
      fixed
      label={t("routingPresets.title")}
      rows={rows}
      rowKey={(row) => row.preset.id}
      onOpen={(row) => onOpen(row.preset.id)}
      dim={(row) => row.preset.disabled}
      columns={[
        {
          key: "name",
          width: 280,
          header: t("routingPresets.col.name"),
          cell: (row) => <PresetName row={row} isDefault={defaultOf(row)} />,
        },
        {
          key: "scope",
          from: "sm",
          width: 100,
          header: t("routingPresets.col.scope"),
          cell: (row) => t(`routingPresets.scope.${row.layer.scope}`),
        },
        {
          key: "rules",
          width: 300,
          header: t("routingPresets.col.order"),
          cell: (row) => <Order row={row} lines={lines} />,
        },
        {
          key: "version",
          from: "lg",
          width: 90,
          header: t("routingPresets.col.version"),
          align: "end",
          cell: (row) => t("routingPresets.version", { version: row.preset.version }),
        },
        {
          key: "keys",
          from: "sm",
          width: 200,
          header: t("routingPresets.col.keys"),
          align: "end",
          sort: (row) => row.preset.keys,
          cell: (row) => <PresetKeys preset={row.preset} />,
        },
      ]}
    />
  );
}
