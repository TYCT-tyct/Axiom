import { LoadMore } from "@axiom/app";
import { Card, DataState, DataTable, EmptyState, type Selection, TableToolbar, useSelection } from "@axiom/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Columns } from "../list-table";
import { useSelected } from "../row-drawer";
import { type User, type UserFilter, userFilters, useUserList } from "./user-list";

type Select = ReturnType<typeof useSelected>[1];
export type Open = {
  selected: string | undefined;
  select: Select;
  // The user that is open, if it is among those loaded, and the keys of the rows as listed.
  open: User | undefined;
  keys: string[];
};

// The users a search found, as a table whose rows open a drawer: what the users, accounts and roles tabs share, each with
// its own columns and its own drawer, which it makes from what is open. The search is on the server (the start of an
// email), the state filter too, and "load more" asks for the next page. A row is opened by what keyOf
// says: the user's own ID, or the account's. A table with bulk has a tick on each row; bulk makes what floats under the
// table from the users ticked (one search or filter is one page: changing either starts the ticks again).
export function UserTable({
  label,
  unit,
  columns,
  keyOf,
  after,
  bulk,
  children,
}: {
  label: string;
  unit: string;
  columns: Columns<User>;
  keyOf: (user: User) => string;
  // What goes under the table.
  after?: ReactNode;
  bulk?: (picked: User[], selection: Selection) => ReactNode;
  children?: (open: Open) => ReactNode;
}) {
  const { t } = useTranslation();
  const list = useUserList();
  const [selected, select] = useSelected();
  const { query, rows, q, filter } = list;
  const searching = Boolean(q) || filter !== "all";
  const selection = useSelection(`${q ?? ""}\n${filter}`);
  return (
    <>
      <TableToolbar<UserFilter>
        label={label}
        search={{ label: t("users.search"), value: list.text, onChange: list.setText }}
        filter={{
          label: t("users.filter.label"),
          value: list.filter,
          options: userFilters.map((value) => ({ value, label: t(`users.filter.${value}`) })),
          onChange: list.setFilter,
        }}
        count={query.status === "success" ? { shown: rows.length, total: rows.length } : undefined}
        unit={unit}
      />
      <Card layout="flush">
        <DataState
          query={query}
          isEmpty={() => rows.length === 0}
          empty={
            <EmptyState title={searching ? t("users.noMatch.title") : t("users.empty.title")}>
              {searching ? t("users.noMatch.body") : t("users.empty.body")}
            </EmptyState>
          }
        >
          {() => (
            <DataTable
              label={label}
              columns={columns}
              rows={rows}
              rowKey={keyOf}
              onOpen={(user) => select(keyOf(user))}
              selected={selected}
              select={bulk ? { selection, label: (user) => user.display_name || user.email } : undefined}
            />
          )}
        </DataState>
        <LoadMore list={query} />
      </Card>
      {after}
      {bulk?.(
        rows.filter((user) => selection.keys.has(keyOf(user))),
        selection,
      )}
      {children?.({
        selected,
        select,
        open: rows.find((user) => keyOf(user) === selected),
        keys: rows.map(keyOf),
      })}
    </>
  );
}
