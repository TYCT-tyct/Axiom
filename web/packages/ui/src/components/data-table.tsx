import { type Key, type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import s from "./data-table.module.css";
import { pickedOf, SelectBox, type Selection } from "./selection";
import { placeholderText } from "./skeleton";
import { RowButton, SectionRow, type SortOrder, Table, Td, Th, TickCell, Tr } from "./table";

type Column<Row> = {
  key: string;
  header: string;
  // How the column is worked out, in a tip on its header (the design's 列名虚线提示).
  hint?: string;
  cell: (row: Row) => ReactNode;
  // end aligns numbers and amounts to the right, in figures of one width; muted is for secondary values.
  align?: "start" | "end";
  muted?: boolean;
  // A width in pixels, which only a fixed table keeps.
  width?: number;
  // The width from which the column shows (the admin's adtx and phx: a phone keeps the two or three that matter).
  from?: "sm" | "md" | "lg" | "xl" | "2xl";
  // On a phone the value goes under the one of the nearest column before it that a phone shows, in that cell, and its own
  // column shows from sm (the board's stacked cells: a supplier's balance under its status).
  under?: boolean;
  // The number a numeric column sorts by; a column with one gets a sort button. A row without a number sorts last
  // from high to low and first from low to high.
  sort?: (row: Row) => number | null | undefined;
};

type Sorting = { key: string; order: Exclude<SortOrder, "none"> } | null;

// A press on a header steps its column through high to low, low to high, and back to the rows' own order (the
// admin's adTbl); a press on another column starts that one at high to low.
const nextSort = (sorting: Sorting, key: string): Sorting =>
  sorting?.key !== key
    ? { key, order: "descending" }
    : sorting.order === "descending"
      ? { key, order: "ascending" }
      : null;

function sorted<Row>(rows: readonly Row[], column: Column<Row> | undefined, sorting: Sorting) {
  const by = column?.sort;
  if (!by || !sorting) return rows;
  const sign = sorting.order === "ascending" ? 1 : -1;
  const value = (row: Row) => by(row) ?? Number.NEGATIVE_INFINITY;
  // toSorted is stable, so rows of one value keep their own order.
  return rows.toSorted((a, b) => {
    const x = value(a);
    const y = value(b);
    return x === y ? 0 : (x < y ? -1 : 1) * sign;
  });
}

// A cell of a row. The first of a row that opens holds a button, which is how a keyboard opens it. below are the columns
// stacked under it on a phone, side by side in one line (an announcement's status, and its actions at the end): a stacked
// value is drawn twice, in its own column and in the stack (data-stacked), and each shows only at its widths.
function Cell<Row>({
  column,
  row,
  open,
  expanded,
  below,
}: {
  column: Column<Row>;
  row: Row;
  open?: () => void;
  expanded?: boolean;
  below?: readonly Column<Row>[];
}) {
  const content = column.cell(row);
  return (
    <Td align={column.align === "end" ? "end" : undefined} muted={column.muted} from={column.from}>
      {open ? (
        <RowButton onClick={open} expanded={expanded}>
          {content}
        </RowButton>
      ) : (
        content
      )}
      {below ? (
        <div className={s.under} data-stacked="">
          {below.map((under) => (
            <div key={under.key}>{under.cell(row)}</div>
          ))}
        </div>
      ) : null}
    </Td>
  );
}

// The columns as the table draws them: a stacked one (under) shown from sm, and each column a phone shows with the
// stacked ones it holds there (below). One with no column before it to go under keeps its own.
function stacking<Row>(columns: readonly Column<Row>[]): (Column<Row> & { below?: Column<Row>[] })[] {
  const below = new Map<string, Column<Row>[]>();
  const stacked = new Set<string>();
  let host: string | undefined;
  for (const column of columns) {
    if (column.under && host) {
      below.set(host, [...(below.get(host) ?? []), column]);
      stacked.add(column.key);
    } else if (!column.from) host = column.key;
  }
  return columns.map((column) =>
    stacked.has(column.key) ? { ...column, from: column.from ?? "sm" } : { ...column, below: below.get(column.key) },
  );
}

// One part of a table listed in parts under one header (the design's 一张表分几段): its rows under a row that names it.
export type TableSection<Row> = {
  key: string;
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  rows: readonly Row[];
};

// What picks rows (the design's 多选): the page's selection, and the words that name a row for its tick.
type Select<Row> = { selection: Selection; label: (row: Row) => string };

// DataTable lists rows under named columns, from data: the Table with its columns described once. A long identifier
// goes in the cell as an Id, in a fixed table with the column's width. A column with a sort number can be sorted from
// its header, and one with a hint explains itself in a tip there. How many rows a filter leaves is the filter row's to
// say (TableToolbar, FilterBar's count), not the table's. flash names a row an edit just changed, which lights once.
// Given onOpen, a row opens its detail (the admin's data-kind rows): a press anywhere on it that is not on a control of
// its own, and the button a keyboard reaches, which is the first column's text, so that column holds text and no
// control. selected is the key of the row whose detail is open. Given detail, a row opens in place instead (the admin's
// 按模型, .admv): onOpen toggles it, the row named by expanded shows detail in a full-width row under it, and its
// button says it is expanded. sections, in place of rows, lists the rows in parts, each sorted within itself. select
// puts a tick before each row, one in the header for every row listed and one in each section's head for its rows.
export function DataTable<Row>({
  label,
  columns,
  rows,
  sections,
  rowKey,
  fixed = false,
  flash,
  onOpen,
  selected,
  detail,
  expanded,
  select,
  dim,
  loading,
}: {
  label: string;
  columns: readonly Column<Row>[];
  rowKey: (row: Row) => Key;
  fixed?: boolean;
  flash?: Key;
  onOpen?: (row: Row) => void;
  selected?: Key | null;
  detail?: (row: Row) => ReactNode;
  expanded?: Key;
  select?: Select<Row>;
  // Which rows are of something that is off, drawn muted.
  dim?: (row: Row) => boolean;
  // How many rows to stand in with placeholder values while the rows are read, for DataState's skeleton.
  loading?: number;
} & ({ rows: readonly Row[]; sections?: never } | { sections: readonly TableSection<Row>[]; rows?: never })) {
  const { t } = useTranslation("common");
  const [sorting, setSorting] = useState<Sorting>(null);
  const [lit, setLit] = useState(flash);
  useEffect(() => setLit(flash), [flash]);
  const sortColumn = columns.find((column) => column.key === sorting?.key);
  const keysOf = (list: readonly Row[]) => list.map((row) => String(rowKey(row)));
  const tick = (list: readonly Row[], name: string) =>
    select ? (
      <SelectBox
        checked={pickedOf(select.selection, keysOf(list))}
        label={name}
        disabled={list.length === 0}
        onChange={() => select.selection.set(keysOf(list), pickedOf(select.selection, keysOf(list)) !== true)}
      />
    ) : undefined;
  const body = (list: readonly Row[]) =>
    sorted(list, sortColumn, sorting).map((row) => (
      <BodyRow
        key={rowKey(row)}
        row={row}
        id={rowKey(row)}
        columns={columns}
        lit={lit}
        onLit={() => setLit(undefined)}
        onOpen={onOpen}
        selected={selected}
        detail={detail}
        expanded={expanded}
        select={select}
        dim={dim?.(row)}
      />
    ));
  const all = sections ? sections.flatMap((part) => part.rows) : (rows ?? []);
  const cols = select ? [{ width: 32 }, ...columns] : columns;
  return (
    <Table interactive={Boolean(onOpen)} label={label} fixed={fixed} cols={cols}>
      <HeadRow
        columns={columns}
        sorting={sorting}
        onSort={(key) => setSorting(nextSort(sorting, key))}
        tick={select ? tick(all, t("selection.all")) : undefined}
      />
      {sections ? (
        sections.map((part) => (
          <tbody key={part.key}>
            <SectionRow
              title={part.title}
              meta={part.meta}
              action={part.action}
              tick={tick(part.rows, t("selection.allIn", { section: part.title }))}
              span={columns.length}
            />
            {body(part.rows)}
          </tbody>
        ))
      ) : (
        <tbody>{loading ? <PlaceholderRows columns={columns} count={loading} /> : body(all)}</tbody>
      )}
    </Table>
  );
}

// Rows of placeholder values under the real columns: a value about as long as the column's name, varied from row to row
// so the bars do not line up like a grid, and a figure's eight characters in a column of numbers.
function PlaceholderRows<Row>({ columns, count }: { columns: readonly Column<Row>[]; count: number }) {
  return Array.from({ length: count }, (_, row) => (
    <Tr key={row}>
      {columns.map((column, at) => (
        <Td key={column.key} align={column.align === "end" ? "end" : undefined} muted={column.muted} from={column.from}>
          {placeholderText(column.align === "end" ? 8 : column.header.length + 4 + ((row * 3 + at) % 5))}
        </Td>
      ))}
    </Tr>
  ));
}

// The header: the tick for every row when rows can be picked, then each column's name, its tip and its sort button.
function HeadRow<Row>({
  columns,
  sorting,
  onSort,
  tick,
}: {
  columns: readonly Column<Row>[];
  sorting: Sorting;
  onSort: (key: string) => void;
  tick?: ReactNode;
}) {
  return (
    <thead>
      <tr>
        {tick ? <TickCell header>{tick}</TickCell> : null}
        {stacking(columns).map((column) => (
          <Th
            key={column.key}
            align={column.align === "end" ? "end" : undefined}
            from={column.from}
            hint={column.hint}
            sort={column.sort ? (sorting?.key === column.key ? sorting.order : "none") : undefined}
            onSort={column.sort ? () => onSort(column.key) : undefined}
          >
            {column.header}
          </Th>
        ))}
      </tr>
    </thead>
  );
}

// A body row, and under it, when it is the one opened in place, its detail across the table.
function BodyRow<Item>({
  row,
  id,
  columns,
  lit,
  onLit,
  onOpen,
  selected,
  detail,
  expanded,
  select,
  dim,
}: {
  row: Item;
  id: Key;
  columns: readonly Column<Item>[];
  lit?: Key;
  onLit: () => void;
  onOpen?: (row: Item) => void;
  selected?: Key | null;
  detail?: (row: Item) => ReactNode;
  expanded?: Key;
  select?: Select<Item>;
  dim?: boolean;
}) {
  const { t } = useTranslation("common");
  const open = detail !== undefined && expanded === id;
  const picked = select?.selection.keys.has(String(id)) ?? false;
  return (
    <>
      <Tr
        flash={lit !== undefined && lit === id}
        onFlashEnd={onLit}
        onOpen={onOpen && (() => onOpen(row))}
        selected={selected === id || open}
        picked={picked}
        dim={dim}
      >
        {select ? (
          <TickCell>
            <SelectBox
              checked={picked}
              label={t("selection.pick", { name: select.label(row) })}
              onChange={() => select.selection.toggle(String(id))}
            />
          </TickCell>
        ) : null}
        {stacking(columns).map((column, at) => (
          <Cell
            key={column.key}
            column={column}
            row={row}
            open={onOpen && at === 0 ? () => onOpen(row) : undefined}
            expanded={detail ? open : undefined}
            below={column.below}
          />
        ))}
      </Tr>
      {open ? (
        <tr className={s.detail}>
          <td colSpan={columns.length + (select ? 1 : 0)}>{detail(row)}</td>
        </tr>
      ) : null}
    </>
  );
}
