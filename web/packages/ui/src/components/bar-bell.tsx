import type { ReactNode, SyntheticEvent } from "react";
import { board, consoleBoard } from "../board-classes";
import { classes } from "../classes";
import { Glyph } from "./glyph";

// The bell in the board's bar and its dropdown, which the shell's popover state opens: one popover is open at a time.
// The count rides on the button; the dropdown's content is drawn only while it is open, so it asks for nothing before.
export function BarBell({
  open,
  onToggle,
  label,
  count,
  countText,
  heading,
  children,
}: {
  open: boolean;
  onToggle: (event: SyntheticEvent) => void;
  label: string;
  count: number;
  countText: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <div className={board.pw}>
      <button
        className={classes(board.ib, consoleBoard.qbell)}
        type="button"
        onClick={onToggle}
        aria-label={label}
        aria-expanded={open}
      >
        <Glyph name="bell" size={20} />
        {count > 0 ? (
          <span className={consoleBoard.qbdg} aria-hidden="true">
            {countText}
          </span>
        ) : null}
      </button>
      <div className={classes(board.pm, board.r, consoleBoard.qinbox, open && board.open)} data-shell="popover">
        {open ? (
          <>
            <span className={board.pmh}>{heading}</span>
            {children}
          </>
        ) : null}
      </div>
    </div>
  );
}
