import type { ReactNode } from "react";
import { classes } from "../classes";
import s from "./board-table.module.css";

export type BoardColumn = {
  key: string;
  head: string;
  // Numbers sit at the row's end.
  end?: boolean;
  // The column leaves the row at this width and narrower.
  hide?: "tablet" | "phone";
  // The column the table is ordered by, set in the text colour.
  on?: boolean;
};

export type BoardRow = { key: string; cells: readonly ReactNode[]; href?: string };

// BoardTable is a models page's table: a heading row and one row per item on a shared grid, every row a link to its
// item when it has an address. columns.wide/tablet/phone are CSS grid templates of the columns still shown at that
// width. cards turns each phone row into a card of heading and value pairs (the lines page); headless leaves the heading
// row out where the rows say what they are (the speed board).
export function BoardTable({
  label,
  columns,
  template,
  rows,
  size = "normal",
  cards = false,
  headless = false,
}: {
  label: string;
  columns: readonly BoardColumn[];
  template: { wide: string; tablet?: string; phone?: string };
  rows: readonly BoardRow[];
  size?: "normal" | "tall" | "short";
  cards?: boolean;
  headless?: boolean;
}) {
  const rowClass = classes(s.row, size === "tall" && s.tall, size === "short" && s.short);
  const cell = (column: BoardColumn, content: ReactNode) => (
    <span
      key={column.key}
      className={classes(s.cell, column.end && s.end, column.on && s.on)}
      data-hide={column.hide}
      data-head={column.head}
    >
      {content}
    </span>
  );
  return (
    <div
      className={classes(s.root, cards && s.cards)}
      style={
        { "--cols": template.wide, "--cols-t": template.tablet, "--cols-p": template.phone } as Record<
          `--${string}`,
          string | undefined
        >
      }
    >
      {headless ? null : (
        <div className={classes(s.row, s.head)} aria-hidden="true">
          {columns.map((column) => cell(column, column.head))}
        </div>
      )}
      <ul className={s.list} aria-label={label}>
        {rows.map((row) => (
          <li key={row.key} className={s.item}>
            {row.href ? (
              <a className={classes(rowClass, s.link)} href={row.href}>
                {columns.map((column, i) => cell(column, row.cells[i]))}
              </a>
            ) : (
              <div className={rowClass}>{columns.map((column, i) => cell(column, row.cells[i]))}</div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
