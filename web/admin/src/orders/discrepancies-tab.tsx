import type { AdminSchemas } from "@axiom/api";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AccountName } from "../account-name";
import { discrepanciesQuery, discrepancyStates } from "../finance-queries";
import { type Columns, ListTable } from "../list-table";
import { ListTime, ShortId, State } from "../parts";
import { useSelected } from "../row-drawer";
import { DiscrepancyDrawer } from "./discrepancy-drawer";
import { discrepancyKind } from "./discrepancy-kinds";

type Discrepancy = AdminSchemas["PaymentDiscrepancy"];
type Standing = "all" | (typeof discrepancyStates)[number];

// The design's columns: the difference, its order, the account, what kind it is, when it was found and where it stands.
// The amounts are the detail's, untyped, and shown in the drawer.
function discrepancyColumns(t: TFunction): Columns<Discrepancy> {
  return [
    { key: "id", from: "sm", header: t("discrepancies.col.id"), cell: (row) => <ShortId id={row.id} /> },
    { key: "order", from: "lg", header: t("discrepancies.col.order"), cell: (row) => <ShortId id={row.order_id} /> },
    { key: "account", header: t("discrepancies.col.account"), cell: (row) => <AccountName id={row.account_id} /> },
    { key: "kind", header: t("discrepancies.kind"), cell: (row) => discrepancyKind(t, row.kind) },
    {
      key: "created",
      from: "lg",
      header: t("discrepancies.col.created"),
      muted: true,
      cell: (row) => <ListTime at={row.created_at} />,
      sort: (row) => (row.created_at ? Date.parse(row.created_at) : null),
    },
    {
      key: "state",
      header: t("discrepancies.status"),
      cell: (row) =>
        row.state ? (
          <State tone={row.state === "open" ? "warn" : "neutral"} tinted>
            {t(`discrepancies.state.${row.state}`)}
          </State>
        ) : (
          "—"
        ),
    },
  ];
}

// The payment differences tab: what the daily reconciliation found that the channel and the site's own records do not
// agree on, open ones first by when they were found. A row opens the two records side by side and the investigation. The
// state is the address's, as before (/orders/discrepancies?state=open).
export function DiscrepanciesTab({ toolbarIn }: { toolbarIn: Element | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useSearch({ strict: false }) as { state?: (typeof discrepancyStates)[number] };
  const [selected, select] = useSelected();
  const [text, setText] = useState("");
  const query = useInfiniteQuery(discrepanciesQuery(state));
  const loaded = query.data?.pages.flatMap((page) => page.data ?? []) ?? [];
  const word = text.trim().toLowerCase();
  const rows = loaded.filter((row) =>
    [row.id, row.kind, row.order_id, row.account_id].some((value) => value?.toLowerCase().includes(word)),
  );
  return (
    <>
      <ListTable<Discrepancy, Standing>
        label={t("orders.tabs.discrepancies")}
        unit={t("discrepancies.unit")}
        search={{ label: t("discrepancies.search"), value: text, onChange: setText }}
        filter={{
          label: t("discrepancies.status"),
          value: state ?? "all",
          options: [
            { value: "all", label: t("discrepancies.allStates") },
            ...discrepancyStates.map((value) => ({ value, label: t(`discrepancies.state.${value}`) })),
          ],
          onChange: (value) =>
            void navigate({
              to: "/orders/discrepancies",
              search: { state: value === "all" ? undefined : value },
              replace: true,
            }),
        }}
        query={query}
        rows={rows}
        loaded={loaded.length}
        rowKey={(row) => row.id ?? ""}
        selected={selected}
        onOpen={(row) => row.id && select(row.id)}
        narrowed={Boolean(word) || Boolean(state)}
        empty={{ title: t("discrepancies.empty"), body: t("discrepancies.emptyBody") }}
        columns={discrepancyColumns(t)}
        dim={(row) => row.state !== "open"}
        toolbarIn={toolbarIn}
      />
      {selected ? (
        <DiscrepancyDrawer id={selected} keys={rows.flatMap((row) => (row.id ? [row.id] : []))} select={select} />
      ) : null}
    </>
  );
}
