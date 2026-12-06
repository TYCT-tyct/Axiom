import { type Selection, useSelection } from "@axiom/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { type Columns, ListTable } from "../list-table";
import { useSelected } from "../row-drawer";
import { signInOff, type User, type UserFilter, userFilters, useUserList } from "./user-list";

type Select = ReturnType<typeof useSelected>[1];
export type Open = {
  selected: string | undefined;
  select: Select;
  // The user that is open, if it is among those loaded, and the keys of the rows as listed.
  open: User | undefined;
  keys: string[];
};

// The users a search found, as a table whose rows open a drawer, which the users tab makes from what is open. The search
// is on the server (the start of an email or a name), the state filter too, and "load more" asks for the next page. A row
// is opened by what keyOf says: the user's own ID. A table with bulk has a tick on each row; bulk makes what floats under the
// table from the users ticked (one search or filter is one page: changing either starts the ticks again).
export function UserTable({
  label,
  unit,
  columns,
  keyOf,
  bulk,
  children,
}: {
  label: string;
  unit: string;
  columns: Columns<User>;
  keyOf: (user: User) => string;
  bulk?: (picked: User[], selection: Selection) => ReactNode;
  children?: (open: Open) => ReactNode;
}) {
  const { t } = useTranslation();
  const list = useUserList();
  const [selected, select] = useSelected();
  const { query, rows, q, filter } = list;
  const selection = useSelection(`${q ?? ""}\n${filter}`);
  return (
    <>
      <ListTable<User, UserFilter>
        label={label}
        unit={unit}
        search={{ label: t("users.search"), value: list.text, onChange: list.setText }}
        filter={{
          label: t("users.filter.label"),
          value: list.filter,
          options: userFilters.map((value) => ({ value, label: t(`users.filter.${value}`) })),
          onChange: list.setFilter,
        }}
        query={query}
        rows={rows}
        loaded={rows.length}
        columns={columns}
        rowKey={keyOf}
        selected={selected}
        onOpen={(user) => select(keyOf(user))}
        select={bulk ? { selection, label: (user) => user.display_name || user.email } : undefined}
        dim={signInOff}
        narrowed={Boolean(q) || filter !== "all"}
        empty={{ title: t("users.empty.title"), body: t("users.empty.body") }}
      />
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
