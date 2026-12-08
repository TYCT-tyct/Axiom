import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { TableToolbar } from "@axiom/boards/ds";
import { DataState, type PanelSteps, Stack, StatusDot, successTone, Text, useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { monitorQuery, notBuilt } from "../monitor-queries";
import { type Mode, modes, trafficOf } from "./upstream";

// How a supplier is reached, in words: 中转站, 自定义接口, 云厂商 (a kind is an attribute, written as text, not a tag).
export function ModeText({ mode }: { mode: Mode }) {
  const { t } = useTranslation();
  return <>{t(`upstream.mode.${mode}`)}</>;
}

// BuiltState is DataState for a section whose operation a node of an earlier release does not have: there it is left
// out, saying nothing, and it appears once the node answers.
export function BuiltState<T>(props: ComponentProps<typeof DataState<T>>) {
  return notBuilt(props.query.error) ? null : <DataState {...props} />;
}

// What the last day's calls say of each supplier and line, for a session that may read the operations monitor; none
// for one that may not, or before the monitor answers.
export function useTraffic() {
  return useTrafficRead().traffic;
}

// useTrafficRead is useTraffic with whether the monitor is still to answer, for a view whose shape (a figure, a
// column) waits for it rather than growing when it arrives.
export function useTrafficRead() {
  const allowed = can(useSession(), "sites.manage");
  const monitor = useQuery({ ...monitorQuery("24h"), enabled: allowed });
  return {
    traffic: monitor.data ? trafficOf(monitor.data.lines ?? [], monitor.data.calls) : undefined,
    pending: allowed && monitor.isPending,
  };
}

// Each status's dot (状态和标签): green working, yellow to watch (接入中, a balance running low), red gone wrong, grey
// stopped.
export const supplierTone = {
  connecting: "warn",
  active: "ok",
  low_balance: "warn",
  needs_attention: "bad",
  paused: "neutral",
  removing: "neutral",
  removed: "neutral",
} as const satisfies Record<AdminSchemas["SupplierStatus"], NonNullable<ComponentProps<typeof StatusDot>["tone"]>>;

// SupplierState names where a supplier stands, and for one that needs a person, why, in full (at most 200 characters in
// the contract).
export function SupplierState({ supplier }: { supplier: AdminSchemas["Supplier"] }) {
  const { t } = useTranslation();
  return (
    <Stack gap={4}>
      <div>
        <StatusDot tone={supplierTone[supplier.status]}>{t(`suppliers.state.${supplier.status}`)}</StatusDot>
      </div>
      {supplier.status_reason ? (
        <Text size="sm" tone="muted">
          {supplier.status_reason}
        </Text>
      ) : null}
    </Stack>
  );
}

// The balance as the supplier counts it, in its own unit: Axiom only turns it into money once the unit is valued.
export function NativeBalance({ supplier }: { supplier: AdminSchemas["Supplier"] }) {
  const { t } = useTranslation();
  const format = useFormat();
  if (supplier.balance_native === undefined) {
    return <>{"—"}</>;
  }
  return (
    <>
      {t("suppliers.balanceNative", {
        value: format.decimal(supplier.balance_native),
        unit: t(`suppliers.native.${supplier.native_unit}`),
      })}
    </>
  );
}

// What one unit of the balance is worth, or the reminder that it is not yet known and the supplier stays out of routing.
export function UnitValue({ supplier }: { supplier: AdminSchemas["Supplier"] }) {
  const { t } = useTranslation();
  const format = useFormat();
  if (supplier.unit_value === undefined) {
    return <StatusDot tone="warn">{t("suppliers.unit.unconfirmed")}</StatusDot>;
  }
  return (
    <>
      {t("suppliers.unit.worth", {
        unit: t(`suppliers.native.${supplier.native_unit}`),
        value: format.decimal(supplier.unit_value),
        currency: supplier.settlement_currency,
      })}
    </>
  );
}

// A share of calls that did not fail, as the board writes it beside its dot in the colour of every rate (successTone).
export function Rate({ rate }: { rate: number | undefined }) {
  if (rate === undefined) return <>{"—"}</>;
  return <StatusDot tone={successTone(rate)}>{`${(rate * 100).toFixed(2)}%`}</StatusDot>;
}

export type ModeFilters = { q: string; mode: "all" | Mode };

// The row above a list of upstream accounts or keys: a search box, the ways in to narrow it to (中转站, 自定义接口,
// 云厂商), and how many of the list's rows (total) they leave.
export function ModeFilter({
  search,
  values,
  onChange,
  count,
  unit,
  children,
}: {
  search: string;
  // What the count counts, when not rows (the accounts are 个).
  unit?: string;
  values: ModeFilters;
  onChange: (values: ModeFilters) => void;
  // Absent while the list's total is not known.
  count?: { shown: number; total: number };
  // What sits at the end of the row, such as 全部检测.
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <TableToolbar<ModeFilters["mode"]>
      label={search}
      search={{ label: search, value: values.q, onChange: (q) => onChange({ ...values, q }) }}
      filter={{
        label: t("upstream.channels.filter"),
        value: values.mode,
        options: [
          { value: "all", label: t("upstream.all") },
          ...modes.map((mode) => ({ value: mode, label: t(`upstream.mode.${mode}`) })),
        ],
        onChange: (mode) => onChange({ ...values, mode }),
      }}
      count={count}
      unit={unit ?? t("upstream.rows")}
    >
      {children}
    </TableToolbar>
  );
}

// What a bar's change leaves picked once done: only the items the server turned down, to be looked at again.
export const keepPicked =
  (selection: { clear: () => void; set: (keys: readonly string[], on: boolean) => void }) => (refused: string[]) => {
    selection.clear();
    selection.set(refused, true);
  };

// The steps of a drawer over a list (PanelSteps): the row before or after the open one, by its ID.
export function stepsOf<Row extends { id: string }>(
  t: (key: "drawerSteps.previous" | "drawerSteps.next") => string,
  index: number,
  rows: readonly Row[],
  go: (id: string | undefined) => void,
): PanelSteps {
  return {
    index,
    count: rows.length,
    onStep: (by) => go(rows[index + by]?.id),
    previousLabel: t("drawerSteps.previous"),
    nextLabel: t("drawerSteps.next"),
  };
}
