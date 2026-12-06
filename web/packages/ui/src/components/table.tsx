import { createContext, type KeyboardEvent, type MouseEvent, type ReactNode, useContext } from "react";
import { board } from "../board-classes";
import { classes } from "../classes";
import s from "./table.module.css";
import { Tooltip } from "./tooltip";

// Board-specific table classes supplied by the consuming design system.
const defaultDesign = {
  table: s.table,
  hover: "",
  phoneHidden: "",
  desktopOnly: "",
  sortHead: "",
  sort: s.sort,
  hint: s.hint,
  current: s.current,
  picked: s.picked,
  dim: s.dim,
  check: s.tick,
  section: s.section,
  sorted: s.sorted,
};
export const TableDesign = createContext(defaultDesign);

// A table scrolls sideways inside its own box (.qtw/.qtbl from AxApp/regions.css) when the window is too narrow, and
// never widens the page. The box is a named region in the tab order, as keyboard users can only scroll what takes focus.
// `fixed` lets a table whose columns are all known give each a width and truncate long values inside it; without it,
// columns size from their widest content. A fixed table's column that shows only from a width (from) leaves its width
// behind with it.
export function Table({
  children,
  label,
  fixed = false,
  interactive,
  cols,
}: {
  children: ReactNode;
  label: string;
  fixed?: boolean;
  interactive?: boolean;
  cols?: readonly { width?: number; from?: Column["from"] }[];
}) {
  const design = useContext(TableDesign);
  const Box = design !== defaultDesign ? "div" : "section";
  return (
    <Box
      role={design !== defaultDesign ? "region" : undefined}
      className={classes(board.qtw, s.box)}
      aria-label={label}
      tabIndex={0}
    >
      <table
        aria-label={label}
        className={classes(board.qtbl, design.table, interactive && design.hover, fixed && s.fixed)}
      >
        {fixed && cols ? (
          <colgroup>
            {cols.map(({ width, from }, i) => (
              <col
                key={i}
                className={classes(s.col, from && s[`from${from}`])}
                style={width ? ({ "--w": `${width}px` } as Record<`--${string}`, string>) : undefined}
              />
            ))}
          </colgroup>
        ) : null}
        {children}
      </table>
    </Box>
  );
}

type Column = {
  align?: "end";
  shrink?: boolean;
  main?: boolean;
  actions?: boolean;
  from?: "sm" | "md" | "lg" | "xl" | "2xl";
};

function useColumn({ align, shrink, main, actions, from }: Column) {
  const design = useContext(TableDesign);
  const width = from === "lg" ? design.desktopOnly : design.phoneHidden;
  return classes(
    align === "end" && board.r,
    align === "end" && s.end,
    (shrink || actions) && s.shrink,
    main && s.main,
    actions && s.actions,
    from && (from === "xl" || from === "2xl" ? s[`from${from}`] : width || s[`from${from}`]),
  );
}

// Tr is a body row. flash lights it once after an edit changed it; onFlashEnd says the light has gone, so the caller
// can flash it again later. A row with onOpen takes a press anywhere on it unless the press is on a control of its own
// (a keyboard uses the button in the row's first cell); selected marks the row whose detail is open, picked one its
// tick picked (the admin's tr.adsel).
export function Tr({
  children,
  flash = false,
  onFlashEnd,
  onOpen,
  selected = false,
  picked = false,
  dim = false,
}: {
  children: ReactNode;
  flash?: boolean;
  onFlashEnd?: () => void;
  onOpen?: () => void;
  selected?: boolean;
  picked?: boolean;
  // A row of something that is off (a person who cannot sign in, an account whose calls are paused): its text is muted.
  dim?: boolean;
}) {
  const design = useContext(TableDesign);
  return (
    <tr
      className={classes(
        flash && s.flash,
        onOpen && s.open,
        onOpen && selected && design.current,
        picked && design.picked,
        dim && design.dim,
      )}
      {...rowEvents(onOpen, design !== defaultDesign)}
      data-picked={picked || undefined}
      onAnimationEnd={flash ? onFlashEnd : undefined}
      aria-selected={onOpen ? selected : undefined}
    >
      {children}
    </tr>
  );
}

function rowEvents(open: (() => void) | undefined, focusRow: boolean) {
  if (!open) return {};
  return {
    tabIndex: focusRow ? 0 : undefined,
    onKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      open();
    },
    onClick(event: MouseEvent<HTMLTableRowElement>) {
      if (!(event.target as Element).closest("a, button, input, select, textarea, label")) open();
    },
  };
}

// RowButton is the text of a row's first cell as the button that opens the row, for a keyboard (the pointer has the row).
// A row that opens in place says whether it is open (expanded).
export function RowButton({
  onClick,
  expanded,
  children,
}: {
  onClick: () => void;
  expanded?: boolean;
  children: ReactNode;
}) {
  const design = useContext(TableDesign);
  return (
    <button
      type="button"
      tabIndex={design === defaultDesign ? undefined : -1}
      className={s.opener}
      onClick={onClick}
      aria-expanded={expanded}
    >
      {children}
    </button>
  );
}

// A sortable header (the admin's adsort) is a button in the cell, and the cell says the order: the arrow points down
// while the column is off or high to low, up when low to high, and turns to the accent once the column sorts.
export type SortOrder = "ascending" | "descending" | "none";

// hint says how a column is worked out (the design's 列名虚线提示, the admin's .adhtip): the header's words underlined
// in dashes, the sentence in a tip on hover or focus. A sortable header's tip shows on hover and is the button's
// description, as a focusable tip inside the button would nest one control in another.
export function Th({
  children,
  sort,
  onSort,
  hint,
  ...layout
}: { children?: ReactNode; sort?: SortOrder; onSort?: () => void; hint?: string } & Column) {
  const design = useContext(TableDesign);
  const active = sort !== undefined && sort !== "none";
  const label = hint ? (
    <Tooltip text={hint} passive={Boolean(onSort)}>
      <span className={design.hint}>{children}</span>
    </Tooltip>
  ) : (
    children
  );
  return (
    <th
      scope="col"
      aria-sort={onSort ? (sort ?? "none") : undefined}
      className={classes(useColumn(layout), onSort && design.sortHead, active && design.current)}
    >
      {onSort ? (
        <button
          type="button"
          className={classes(design.sort, active && design.sorted)}
          onClick={onSort}
          aria-description={hint}
        >
          <span>{label}</span>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d={sort === "ascending" ? "M6 9.5v-7M3 5.5l3-3 3 3" : "M6 2.5v7M3 6.5l3 3 3-3"} />
          </svg>
        </button>
      ) : (
        label
      )}
    </th>
  );
}

// SectionRow heads one section of a table that lists its rows in parts under one header (the design's 一张表分几段,
// the admin's tr.adzh): the section's name, a few words about it (meta) and an action at the end, across the columns.
// tick is the tick that picks the section's rows, in the column of the rows' ticks.
export function SectionRow({
  title,
  meta,
  action,
  tick,
  span,
}: {
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  tick?: ReactNode;
  span: number;
}) {
  const design = useContext(TableDesign);
  return (
    <tr className={design.section}>
      {tick !== undefined ? <td className={design.check}>{tick}</td> : null}
      <th scope="colgroup" colSpan={span}>
        <div className={s.sectionLine}>
          <b>{title}</b>
          {meta ? <span className={s.sectionMeta}>{meta}</span> : null}
          {action ? <span className={s.sectionAction}>{action}</span> : null}
        </div>
      </th>
    </tr>
  );
}

// TickCell is the narrow first cell that holds a row's tick (the admin's td.adckc).
export function TickCell({ header = false, children }: { header?: boolean; children: ReactNode }) {
  const design = useContext(TableDesign);
  return header ? (
    <th scope="col" className={design.check}>
      {children}
    </th>
  ) : (
    <td className={design.check}>{children}</td>
  );
}

export function Td({
  children,
  colSpan,
  muted = false,
  mono = false,
  ...layout
}: { children?: ReactNode; colSpan?: number; muted?: boolean; mono?: boolean } & Column) {
  return (
    <td
      colSpan={colSpan}
      className={classes(useColumn(layout), muted && board.mut, mono && board.mono, mono && s.mono)}
    >
      {children}
    </td>
  );
}
