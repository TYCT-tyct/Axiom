import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { DrawerFacts, DrawerSection } from "@axiom/boards/ds";
import { ActionButton, Cluster, StatusDot, Text, useFormat, useUrlParams } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ComponentProps, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAllSuppliers } from "../all-suppliers";
import { ChangeDialog } from "../change";
import { alertTitle } from "../dashboard-todo";
import { type Columns, ListTable } from "../list-table";
import en from "../locales/en/alert-events";
import enDashboard from "../locales/en/dashboard";
import enMonitor from "../locales/en/monitor";
import zh from "../locales/zh/alert-events";
import zhDashboard from "../locales/zh/dashboard";
import zhMonitor from "../locales/zh/monitor";
import { Freshness, MonitorTabs } from "../monitor-tabs";
import { Code, Json, ListTime, Named, PageBody, Time } from "../parts";
import { alertEventsQuery } from "../policy-queries";
import { RowDrawer } from "../row-drawer";

export const messages = { zh: { alertEvents: zh }, en: { alertEvents: en } };
// The alert's sentence is the dashboard's (todo.alerts), so a kind reads the same on both pages.
export const namespaces = {
  monitor: { zh: zhMonitor, en: enMonitor },
  dashboard: { zh: zhDashboard, en: enDashboard },
};

type Event = AdminSchemas["AlertEvent"];
type Receipt = AdminSchemas["AlertReceipt"];
type Filter = "all" | "open" | "resolved";

// The open event is in the address, so the shell's bell opens one (?event=<id>) and Back closes it.
const selection = { event: "" };
const filters = ["all", "open", "resolved"] as const satisfies readonly Filter[];
const isOpen = (event: Event) => event.state !== "resolved";

// The alerts tab of 运维监控 (adPg_ops, alerts): every alert the platform raised, newest first, narrowed on the loaded
// pages by what it says and by whether it is resolved; a row opens its drawer, with the notifications sent for it and
// the way to resolve it.
export default function AlertEvents() {
  const { t } = useTranslation();
  const { t: monitor } = useTranslation("monitor");
  const query = useInfiniteQuery(alertEventsQuery);
  const titled = useTitle();
  const [{ event: selected }, setUrl] = useUrlParams(selection);
  const select = async (id: string | undefined, how: "open" | "step" = "open") =>
    setUrl({ event: id }, id && how === "open" ? "push" : "replace");
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const loaded = query.data?.pages.flatMap((page) => page.data ?? []) ?? [];
  const word = text.trim().toLowerCase();
  const rows = loaded.filter(
    (event) =>
      (filter === "all" || (filter === "open") === isOpen(event)) &&
      [titled(event), event.key, event.kind].some((value) => value?.toLowerCase().includes(word)),
  );
  const keys = rows.flatMap((event) => (event.id ? [event.id] : []));
  const open = query.isSuccess && selected ? loaded.find((event) => event.id === selected) : undefined;
  return (
    <>
      <PageBody
        route="ops"
        title={monitor("title")}
        actions={
          <Cluster gap={8}>
            <Freshness readAt={query.dataUpdatedAt} read="alert-events" />
            <ActionButton asChild>
              <Link to="/alert-configuration">{monitor("rules")}</Link>
            </ActionButton>
          </Cluster>
        }
        tabs={<MonitorTabs current="alerts" />}
      >
        <ListTable<Event, Filter>
          label={t("nav.alertEvents")}
          unit={t("alertEvents.unit")}
          search={{ label: t("alertEvents.search"), value: text, onChange: setText }}
          filter={{
            label: t("alertEvents.status"),
            value: filter,
            options: filters.map((value) => ({ value, label: t(`alertEvents.filters.${value}`) })),
            onChange: setFilter,
          }}
          query={query}
          rows={rows}
          loaded={loaded.length}
          rowKey={(event) => event.id ?? ""}
          selected={selected || undefined}
          onOpen={(event) => event.id && select(event.id)}
          narrowed={Boolean(word) || filter !== "all"}
          empty={{ title: t("alertEvents.empty"), body: t("alertEvents.emptyBody") }}
          columns={alertColumns(t, titled)}
          dim={(event) => !isOpen(event)}
        />
      </PageBody>
      {open?.id ? <AlertDrawer event={open} keys={keys} select={select} titled={titled} /> : null}
    </>
  );
}

// An open alert's drawer, and once it is being resolved, the dialog that resolves it in its place.
function AlertDrawer({
  event,
  keys,
  select,
  titled,
}: {
  event: Event;
  keys: readonly string[];
  select: (id: string | undefined, how?: "open" | "step") => Promise<void>;
  titled: (event: Event) => string;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const [resolving, setResolving] = useState(false);
  const id = event.id ?? "";
  if (resolving) return <Resolve id={id} onClose={() => void select(undefined)} />;
  return (
    <RowDrawer
      title={titled(event)}
      subtitle={[event.key, event.fired_at && format.dateTime(new Date(event.fired_at))]
        .filter(Boolean)
        .join(t("alertEvents.join"))}
      keys={keys}
      selected={id}
      select={select}
      footer={
        isOpen(event) ? (
          <ActionButton variant="pri" onClick={() => setResolving(true)}>
            {t("alertEvents.resolve")}
          </ActionButton>
        ) : undefined
      }
    >
      <Details event={event} />
    </RowDrawer>
  );
}

// An alert's sentence, naming its upstream account by the name the signal carries or the list of upstream accounts.
function useTitle() {
  const { t, i18n } = useTranslation("dashboard");
  const { suppliers } = useAllSuppliers(can(useSession(), "suppliers.view"));
  const names = new Map(suppliers.map((one) => [one.id, one.name]));
  const has = (key: string) => i18n.exists(key, { ns: "dashboard" });
  return (event: Event) => alertTitle(event, names, { t, has, hour: String, number: String });
}

// How pressing an alert is: red when it is severe and open, yellow when open, grey once resolved.
const toneOf = (event: Event): ComponentProps<typeof StatusDot>["tone"] =>
  !isOpen(event) ? "neutral" : event.severity === "critical" ? "bad" : "warn";

// The notifications sent for it, as one line: how many went through, or how many did not; a node that does not list
// them says nothing about them.
function sent(t: TFunction, receipts: readonly Receipt[] | undefined) {
  if (receipts === undefined) return "—";
  if (!receipts.length) return <Text tone="faint">{t("alertEvents.noReceipts")}</Text>;
  const failed = receipts.filter((receipt) => receipt.state === "failed").length;
  if (failed) return <Text tone="warn">{t("alertEvents.failedCount", { count: failed })}</Text>;
  const delivered = receipts.filter((receipt) => receipt.state === "delivered").length;
  return delivered === receipts.length
    ? t("alertEvents.deliveredCount", { count: delivered })
    : t("alertEvents.sendingCount", { count: receipts.length - delivered });
}

// The design's columns: the alert and what it is about, when it fired, its notifications, and whether it is resolved, an
// open one in medium weight.
function alertColumns(t: TFunction, titled: (event: Event) => string): Columns<Event> {
  return [
    {
      key: "alert",
      header: t("alertEvents.alert"),
      cell: (event) => (
        <Named name={titled(event)} sub={event.key} lead={<StatusDot tone={toneOf(event)}>{null}</StatusDot>} />
      ),
    },
    { key: "value", header: t("alertEvents.value"), from: "sm", cell: (event) => event.fields?.value ?? "—" },
    {
      key: "rule",
      header: t("alertEvents.rule"),
      from: "lg",
      cell: (event) =>
        [...new Set(event.receipts?.flatMap((receipt) => (receipt.rule_id ? [receipt.rule_id] : [])))].join(
          t("alertEvents.join"),
        ) || "—",
    },
    {
      key: "fired",
      header: t("alertEvents.fired"),
      from: "sm",
      muted: true,
      cell: (event) => <ListTime at={event.fired_at} />,
    },
    { key: "sent", header: t("alertEvents.sent"), from: "lg", muted: true, cell: (event) => sent(t, event.receipts) },
    {
      key: "state",
      header: t("alertEvents.status"),
      cell: (event) =>
        isOpen(event) ? (
          <Text as="span" medium>
            {t("alertEvents.open")}
          </Text>
        ) : (
          <Text as="span" tone="muted">
            {t("alertEvents.closed")}
          </Text>
        ),
    },
  ];
}

const severities = ["info", "warning", "critical"] as const;

function Details({ event }: { event: Event }) {
  const { t } = useTranslation();
  const format = useFormat();
  const severity = severities.find((known) => known === event.severity);
  return (
    <>
      <DrawerFacts
        rows={[
          [t("alertEvents.kind"), <Code key="kind">{event.kind}</Code>],
          [t("alertEvents.severityLabel"), severity ? t(`alertEvents.severity.${severity}`) : (event.severity ?? "—")],
          [t("alertEvents.occurrences"), event.occurrences === undefined ? "—" : format.number(event.occurrences)],
          [t("alertEvents.fired"), <Time key="fired" at={event.fired_at} />],
          [t("alertEvents.resolved"), <Time key="resolved" at={event.resolved_at} />],
          [t("alertEvents.id"), <Code key="id">{event.id}</Code>],
        ]}
      />
      {event.fields && Object.keys(event.fields).length ? (
        <Json label={t("alertEvents.fields")} value={event.fields} />
      ) : null}
      <DrawerSection title={t("alertEvents.receipts")}>
        {event.receipts?.length ? (
          <DrawerFacts
            rows={event.receipts.map((receipt) => [
              receipt.rule_id ?? "—",
              <span key={receipt.id ?? `${receipt.rule_id}/${receipt.sequence}`}>
                {receipt.state ? t(`alertEvents.receipt.${receipt.state}`) : "—"}{" "}
                <Time at={receipt.delivered_at ?? receipt.at} />
              </span>,
            ])}
          />
        ) : (
          <Text tone="faint">{t("alertEvents.noReceipts")}</Text>
        )}
      </DrawerSection>
    </>
  );
}

function Resolve({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`resolve-alert:${id}`}
      title={t("alertEvents.resolve")}
      action={t("alertEvents.resolve")}
      intro={<Code>{id}</Code>}
      read={() => id}
      send={(event_id, { key, reason }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/alerts/events/{event_id}/resolve", {
            params: { path: { event_id }, header: { "Idempotency-Key": key } },
            body: { reason },
          }),
        )
      }
      done={() => <p>{t("alertEvents.resolvedDone")}</p>}
      onClose={onClose}
    />
  );
}
