import type { AdminSchemas } from "@axiom/api";
import { IdText, Mono, PageHead, Text } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AuditDrawer } from "../audit-drawer";
import { useEventLabel } from "../audit-events";
import { AuditExactFilters } from "../audit-filters";
import { type Actors, actors, auditMatches } from "../audit-search";
import { type Columns, ListTable, useMoreConditions } from "../list-table";
import { emptyOf } from "../loaded-search";
import en from "../locales/en/audit";
import enEvents from "../locales/en/audit-events";
import zh from "../locales/zh/audit";
import zhEvents from "../locales/zh/audit-events";
import { usePanelSteps } from "../panel-steps";
import { ListTime, PageBody } from "../parts";
import { adminAuditQuery } from "../queries";
import s from "./audit.module.css";

// The page's words, and the words for the actions, are loaded with it: they would otherwise weigh on the first screen.
export const messages = {
  zh: { audit: zh, auditEvents: zhEvents },
  en: { audit: en, auditEvents: enEvents },
};

type Entry = AdminSchemas["AuditEntry"];

// The audit log is read-only and immutable: every change made in the admin, newest first, with an entry's detail in a
// drawer over the list. The box and the segment narrow what is loaded (the API has no free-text search); a link from
// another page can still bring exact conditions in the address, which the list is then read with. It is a separate
// permission from calls, so support can answer a bill without reading every operator's changes.
export default function Audit() {
  const { t } = useTranslation();
  const label = useEventLabel();
  const filters = useSearch({ from: "/app/audit" });
  const audit = useInfiniteQuery(adminAuditQuery(filters));
  const [text, setText] = useState("");
  const [who, setWho] = useState<Actors>("all");
  const loaded = audit.data?.pages.flatMap((page) => page.data ?? []) ?? [];
  const rows = loaded.filter((entry) => auditMatches(entry, text, who, label(entry.action).text));
  // With rows still to load, a search that finds none in those loaded is not "nothing matches" (loaded-search.ts).
  const empty = emptyOf({
    searching: Boolean(text.trim()) || who !== "all",
    more: audit.hasNextPage,
    exact: Object.values(filters).some(Boolean),
  });
  const [selected, select] = useState<string>();
  const open = rows.find((entry) => entry.id === selected);
  const steps = usePanelSteps(rows, selected ?? "", (entry) => entry.id, select);
  const columns = useColumns();
  const more = useMoreConditions(
    t("audit.more"),
    <AuditExactFilters filters={filters} />,
    Object.values(filters).some(Boolean),
  );
  return (
    <>
      <PageBody>
        <PageHead title={t("shell.nav.audit")} />
        <ListTable<Entry, Actors>
          label={t("shell.nav.audit")}
          unit={t(audit.hasNextPage ? "audit.unitLoaded" : "audit.unit")}
          search={{ label: t("audit.search"), value: text, onChange: setText }}
          filter={{
            label: t("audit.actorLabel"),
            value: who,
            options: actors.map((value) => ({ value, label: t(`audit.actors.${value}`) })),
            onChange: setWho,
          }}
          query={audit}
          rows={rows}
          loaded={loaded.length}
          columns={columns}
          rowKey={(entry) => entry.id ?? ""}
          selected={selected}
          onOpen={(entry) => select(entry.id)}
          empty={
            empty === "loaded"
              ? { title: t("audit.loadedNone.title"), body: t("audit.loadedNone.body", { count: loaded.length }) }
              : { title: t("audit.empty.title"), body: t("audit.empty.body") }
          }
          narrowed={empty === "noMatch"}
          {...more}
        />
      </PageBody>
      {open ? <AuditDrawer entry={open} steps={steps} onClose={() => select(undefined)} /> : null}
    </>
  );
}

// The action in words; one the words do not know is a generic label with its own name under it, in mono.
function Action({ entry }: { entry: Entry }) {
  const label = useEventLabel()(entry.action);
  return (
    <>
      <Text as="span" medium>
        {label.text}
      </Text>
      {label.raw ? (
        <Text as="div" size="sm" tone="faint">
          <Mono>{label.raw}</Mono>
        </Text>
      ) : null}
    </>
  );
}

// The kinds of actor the log has words for; any other is shown as the log wrote it.
const kinds = ["user", "operations_agent", "system", "management_key"] as const;
const named = (kind: string): kind is (typeof kinds)[number] => (kinds as readonly string[]).includes(kind);

// Who made the change, on one line as the design's row: its kind in words (a person, an operations agent), and its ID.
// The entry has no name for it.
function Actor({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  if (!entry.actor_id) return "—";
  const kind = entry.actor_kind;
  return (
    <span className={s.actor}>
      {kind && named(kind) ? t(`audit.actorKind.${kind}`) : kind}
      <IdText value={entry.actor_id} />
    </span>
  );
}

// A free text cut to one line, the whole of it in its title (the design's .adell).
const Cut = ({ text }: { text: string }) => (
  <span className={s.ell} title={text}>
    {text}
  </span>
);

function useColumns(): Columns<Entry> {
  const { t } = useTranslation();
  return [
    { key: "at", header: t("audit.col.at"), from: "sm", muted: true, cell: (entry) => <ListTime at={entry.at} /> },
    { key: "actor", header: t("audit.col.actor"), cell: (entry) => <Actor entry={entry} /> },
    { key: "action", header: t("audit.col.action"), cell: (entry) => <Action entry={entry} /> },
    {
      key: "target",
      header: t("audit.col.target"),
      from: "sm",
      cell: (entry) =>
        entry.target_id ? <Cut text={[entry.target_kind, entry.target_id].filter(Boolean).join(" ")} /> : "—",
    },
    {
      key: "reason",
      header: t("audit.col.reason"),
      from: "lg",
      muted: true,
      cell: (entry) => (entry.reason ? <Cut text={entry.reason} /> : null),
    },
  ];
}
