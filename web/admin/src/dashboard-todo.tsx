import { can, useSession } from "@axiom/app";
import { Card, InlineError, Loading, placeholderText, type RowItem, RowList, Text, useFormat } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAllSuppliers } from "./all-suppliers";
import { byUrgency, type Source, splitAlerts, type Todo, todoStatus } from "./dashboard";
import { discrepanciesQuery } from "./finance-queries";
import { shortBalances } from "./health";
import { alertEventsQuery } from "./policy-queries";
import { accountQuery, approvalsQuery, paymentRefundsQuery, pendingMappingsQuery, publicationsQuery } from "./queries";

// How many of what needs doing the card lists before "see N more" (the board shows five).
const shown = 5;

type Item = RowItem & Todo;
type Page<T> = { pages: { data?: T[] | null }[] } | undefined;
const firstPage = <T,>(data: Page<T>) => data?.pages[0]?.data ?? [];

// How a query of the lists below stands, for todoStatus: the session may not read it (enabled), it has not answered
// (pending), it failed, or it has pages that were not read.
const sourceOf = (
  enabled: boolean,
  query: { isPending: boolean; isError: boolean; hasNextPage?: boolean },
): Source => ({ enabled, pending: query.isPending, failed: query.isError, more: query.hasNextPage ?? false });

// What waits for a person, read from the lists the pages behind it show: proposals to decide, alerts not resolved (the
// spend anomalies counted as one), upstream balances that will not last 5 days, refunds waiting for a review,
// differences with the payment channel, upstream models not yet tied to the catalog, and new sale prices not yet
// published. Each list is its first page only, as the sidebar's counts are, and a list the session may not read adds
// nothing; status says whether every list that is read has answered and was read to its end, which is what "nothing
// needs doing" may be said on.
function useWaiting() {
  const session = useSession();
  const manage = can(session, "sites.manage");
  const owner = useQuery({ ...accountQuery(session.account), enabled: manage });
  const site = owner.data?.site_id;
  const publications = useQuery({ ...publicationsQuery, enabled: can(session, "pricing.view") });
  const suppliersAllowed = can(session, "suppliers.view");
  const { suppliers, ready, query: supplierList } = useAllSuppliers(suppliersAllowed);
  const names = new Map(suppliers.map((one) => [one.id, one.name]));
  const alertList = useInfiniteQuery({ ...alertEventsQuery, enabled: manage });
  const approvalList = useInfiniteQuery({
    ...approvalsQuery("pending"),
    enabled: can(session, "operations.approve"),
  });
  const refundList = useInfiniteQuery({ ...paymentRefundsQuery(site ?? "", "frozen"), enabled: Boolean(site) });
  const differenceList = useInfiniteQuery({ ...discrepanciesQuery("open"), enabled: manage });
  const mappingList = useInfiniteQuery({ ...pendingMappingsQuery(), enabled: suppliersAllowed });
  const { anomalies, others } = splitAlerts(firstPage(alertList.data));
  const status = todoStatus([
    sourceOf(manage, alertList),
    sourceOf(can(session, "operations.approve"), approvalList),
    // The refunds wait for the owner's site to be known.
    {
      enabled: manage,
      pending: owner.isPending || (Boolean(site) && refundList.isPending),
      failed: owner.isError || refundList.isError,
      more: refundList.hasNextPage,
    },
    sourceOf(manage, differenceList),
    sourceOf(suppliersAllowed, mappingList),
    { enabled: suppliersAllowed, pending: !ready && !supplierList.isError, failed: supplierList.isError, more: false },
    sourceOf(can(session, "pricing.view"), publications),
  ]);
  return {
    status,
    names,
    approvals: firstPage(approvalList.data),
    alerts: others,
    anomalies,
    balances: shortBalances(
      suppliers.map((one) => ({ id: one.id, status: one.status, balanceDays: one.balance_days })),
    ).map(({ id, days }) => ({ id, days, name: names.get(id) ?? "" })),
    refunds: firstPage(refundList.data).length,
    differences: firstPage(differenceList.data).length,
    mappings: firstPage(mappingList.data).length,
    unpublished: (publications.data?.data ?? []).filter(
      (publication) => publication.status === "pending" || publication.status === "blocked",
    ).length,
  };
}

type Waiting = ReturnType<typeof useWaiting>;
type Kind = "approvals" | "refunds" | "differences" | "mappings" | "prices" | "anomalies";
type Words = {
  t: TFunction<"dashboard">;
  hour: (at: Date) => string;
  number: (n: number) => string;
  // whether the dashboard's words have a sentence at this key
  has: (key: string) => boolean;
};
type AlertEvent = Waiting["alerts"][number];

// An alert in words: its kind's sentence (todo.alerts, nested as the kind's dots are), naming the upstream account it is
// about, by the name the signal carries or else the account whose ID leads its key; a kind without a sentence shows its
// code. The low-balance alert of one key names the key by its last characters.
export function alertTitle(event: AlertEvent, names: ReadonlyMap<string, string>, { t, has }: Words) {
  const kind = event.kind ?? "";
  const key = `todo.alerts.${kind}`;
  if (!kind || !has(key)) {
    return t("todo.alertUnknown", { kind });
  }
  const fields = event.fields ?? {};
  const supplier = fields.supplier || names.get((event.key ?? "").split("/")[0] ?? "");
  return t(key as "todo.alertUnknown", {
    supplier: supplier || t("todo.someSupplier"),
    key: fields.key_hint,
    context: fields.key_hint ? "key" : undefined,
  });
}

// The rows of what waits, most pressing first (adTodo). A kind with nothing waiting has no row.
function todoOf(waiting: Waiting, words: Words): Item[] {
  const { t, hour, number } = words;
  const counted = (kind: Kind, count: number) => t(`todo.${kind}`, { count, n: number(count) });
  const items: Item[] = waiting.alerts.map((event) => ({
    key: `alert:${event.id}`,
    rank: event.severity === "critical" ? 0 : 2,
    tone: event.severity === "critical" ? "bad" : "warn",
    title: alertTitle(event, waiting.names, words),
    sub: event.fired_at ? t("todo.alertSub", { time: hour(new Date(event.fired_at)) }) : undefined,
    link: <Link to="/alert-events" search={{ event: event.id ?? "" }} />,
  }));
  items.push(
    ...waiting.balances.map((balance) => ({
      key: `balance:${balance.id}`,
      rank: 2 as const,
      tone: "warn" as const,
      title: t("todo.balance", { name: balance.name, count: balance.days }),
      sub: t("todo.balanceSub"),
      link: <Link to="/suppliers/$supplierId" params={{ supplierId: balance.id }} />,
    })),
  );
  if (waiting.anomalies.length > 0) {
    items.push({
      key: "anomalies",
      rank: 2,
      tone: "warn",
      title: counted("anomalies", waiting.anomalies.length),
      sub: t("todo.anomaliesSub"),
      link: <Link to="/alert-events" />,
    });
  }
  if (waiting.approvals.length > 0) {
    const first = Math.min(...waiting.approvals.map((approval) => Date.parse(approval.expires_at)));
    items.push({
      key: "approvals",
      rank: 1,
      title: counted("approvals", waiting.approvals.length),
      sub: t("todo.approvalsSub", { time: hour(new Date(first)) }),
      link: <Link to="/approvals" search={{ state: undefined }} />,
    });
  }
  const rest: [Kind, number, Item["link"], string?][] = [
    ["refunds", waiting.refunds, <Link key="r" to="/orders" search={{}} />],
    ["differences", waiting.differences, <Link key="d" to="/payment-discrepancies" search={{ state: "open" }} />],
    ["mappings", waiting.mappings, <Link key="m" to="/suppliers" search={{ tab: "inbox" }} />, t("todo.mappingsSub")],
    ["prices", waiting.unpublished, <Link key="p" to="/pricing" />],
  ];
  for (const [key, count, link, sub] of rest) {
    if (count > 0) items.push({ key, rank: 3, title: counted(key, count), sub, link });
  }
  return byUrgency(items);
}

// The card while its lists are being read: rows as the list will draw them.
const loadingItems: RowItem[] = [0, 1, 2].map((key) => ({
  key,
  tone: "neutral",
  title: placeholderText(28),
  sub: placeholderText(20),
}));

// The rows once every list has answered: the first five and "see N more", and "nothing needs doing" only when nothing was
// left unread.
function TodoRows({ items, complete }: { items: Item[]; complete: boolean }) {
  const { t } = useTranslation("dashboard");
  const [all, setAll] = useState(false);
  return (
    <>
      <RowList
        label={t("todo.title")}
        items={all ? items : items.slice(0, shown)}
        empty={complete ? t("todo.none") : undefined}
        alignTop
        more={
          items.length > shown
            ? {
                label: all ? t("todo.fewer") : t("todo.more", { count: items.length - shown }),
                onPress: () => setAll(!all),
              }
            : undefined
        }
      />
      {complete ? null : (
        <Text size="sm" tone="faint">
          {t("todo.incomplete")}
        </Text>
      )}
    </>
  );
}

export function TodoCard() {
  const { t, i18n } = useTranslation("dashboard");
  const format = useFormat();
  const waiting = useWaiting();
  const { state, complete } = waiting.status;
  const has = (key: string) => i18n.exists(key, { ns: "dashboard" });
  const items = todoOf(waiting, { t, hour: format.hour, number: format.number, has });
  return (
    <Card
      layout="flush"
      title={t("todo.title")}
      actions={
        state === "ready" && items.length > 0 ? (
          <Text as="span" size="sm" tone="faint" numeric>
            {t("todo.count", { count: items.length })}
          </Text>
        ) : undefined
      }
    >
      {state === "failed" ? (
        <InlineError>{t("todo.failed")}</InlineError>
      ) : (
        <Loading
          pending={state === "loading"}
          skeleton={<RowList label={t("todo.title")} items={loadingItems} alignTop />}
        >
          {() => <TodoRows items={items} complete={complete} />}
        </Loading>
      )}
    </Card>
  );
}
