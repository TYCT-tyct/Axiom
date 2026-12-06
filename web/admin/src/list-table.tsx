import { LoadMore } from "@axiom/app";
import { ActionButton, Card, DataState, DataTable, EmptyState, Stack, TableToolbar, type useFormat } from "@axiom/ui";
import { type ComponentProps, type Key, type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

// What a table's columns are, and the formats a column's cells write dates and amounts with.
export type Columns<T> = ComponentProps<typeof DataTable<T>>["columns"];
export type Format = ReturnType<typeof useFormat>;

type Query = ComponentProps<typeof LoadMore>["list"] & ComponentProps<typeof DataState>["query"];

// ListTable is a list page's table (the admin's adTbl): the toolbar over it, the table in a card, and "load more" under it.
// What the search and the filter narrow, and how, is the page's: it passes the rows that are left and how many were loaded,
// so the toolbar can say "3 / 10". With onOpen a row opens its drawer, and selected is the open one's key.
export function ListTable<T, V extends string = string>({
  label,
  title,
  lede,
  unit,
  search,
  filter,
  query,
  rows,
  loaded,
  columns,
  rowKey,
  selected,
  onOpen,
  select,
  dim,
  empty,
  narrowed,
  toolbarEnd,
  panel,
  notice,
  foot,
  headToolbar = false,
  toolbarIn,
}: {
  label: string;
  // A heading for the card the rows are in, when the page has more than one card.
  title?: string;
  lede?: string;
  unit: string;
  search: { label: string; value: string; onChange: (value: string) => void };
  filter?: ComponentProps<typeof TableToolbar<V>>["filter"];
  query: Query;
  rows: readonly T[];
  loaded: number;
  columns: ComponentProps<typeof DataTable<T>>["columns"];
  rowKey: (row: T) => Key;
  selected?: string;
  onOpen?: (row: T) => void;
  // A tick on each row, for a list the page does bulk work on.
  select?: ComponentProps<typeof DataTable<T>>["select"];
  dim?: ComponentProps<typeof DataTable<T>>["dim"];
  empty: { title: string; body: string };
  // Whether a search or a filter is on, which is why a list with nothing in it has nothing in it.
  narrowed: boolean;
  // What the toolbar has at its end (a button), what opens under it, what the card says over its rows and under them.
  toolbarEnd?: ReactNode;
  panel?: ReactNode;
  notice?: ReactNode;
  foot?: ReactNode;
  // The toolbar sits in the card's head, for a page whose design draws the card bare (the platform roles).
  headToolbar?: boolean;
  // The toolbar sits in this element instead, for a list whose design draws none, so the rows start where the design's
  // do (a page head's actions: useToolbarSlot); null while the element is not there yet.
  toolbarIn?: Element | null;
}) {
  const { t } = useTranslation();
  // The toolbar and what is under it are one block, so the page's gap does not come between them: the design's toolbar is 12px
  // over its table.
  const bar = (
    <TableToolbar<V>
      label={label}
      search={search}
      filter={filter}
      count={query.status === "success" ? { shown: rows.length, total: loaded } : undefined}
      unit={unit}
    >
      {toolbarEnd}
    </TableToolbar>
  );
  return (
    <div>
      {toolbarIn !== undefined ? toolbarIn && createPortal(bar, toolbarIn) : headToolbar ? null : bar}
      <Stack gap={12}>
        {panel}
        <Card layout="flush" title={title} lede={lede} foot={foot} actions={headToolbar ? bar : undefined}>
          {notice}
          <DataState
            query={query}
            isEmpty={() => rows.length === 0}
            skeleton={<DataTable label={label} columns={columns} rows={[]} rowKey={rowKey} loading={8} />}
            empty={
              narrowed ? (
                <EmptyState title={t("list.noMatch.title")}>{t("list.noMatch.body")}</EmptyState>
              ) : (
                <EmptyState title={empty.title}>{empty.body}</EmptyState>
              )
            }
          >
            {() => (
              <DataTable
                label={label}
                columns={columns}
                rows={rows}
                rowKey={rowKey}
                selected={selected}
                onOpen={onOpen}
                select={select}
                dim={dim}
              />
            )}
          </DataState>
          <LoadMore list={query} />
        </Card>
      </Stack>
    </div>
  );
}

// The exact conditions a list takes beyond its box and segment, folded behind a button at the toolbar's end (the design's
// toolbar has the box and the segment only): end goes in the toolbar, panel under it. It starts open when the address
// already carries conditions, so a link that names some shows them.
export function useMoreConditions(label: string, form: ReactNode, open: boolean) {
  const [shown, setShown] = useState(open);
  return {
    toolbarEnd: (
      <ActionButton variant="gho" size="sm" aria-expanded={shown} onClick={() => setShown(!shown)}>
        {label}
      </ActionButton>
    ),
    panel: shown ? form : null,
  };
}
