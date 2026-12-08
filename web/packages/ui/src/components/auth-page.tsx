import type { ReactNode } from "react";
import { board } from "../board-classes";
import { classes } from "../classes";
import s from "./auth-page.module.css";
import { BoardMark } from "./board-shell";
import { usePageTitle } from "./page-title";
import { PreferenceSwitches } from "./preferences";

// AuthPage is the page around a sign-in or two-step form of an app without a sign-in board (the admin), as the AxAdmin
// board draws it (adAuth): one card in the middle with the site's mark, the form's heading, a line under it, the form,
// a note and the ways out, and under the card a line naming the app and its version. The preference switches stay in
// the top corner, where a signed-out page has them (docs/frontend.md「决策与理由」). It is its own page (main, heading,
// title), as the pages inside an app's shell are.
export function AuthPage({
  title,
  description,
  note,
  footer,
  colophon,
  name,
  logoUrl,
  children,
}: {
  title: string;
  description?: string;
  note?: ReactNode;
  footer?: ReactNode;
  colophon?: string;
  name?: string;
  logoUrl?: string;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className={classes(board.board, board.ax, board.ov, s.root)}>
      <header className={s.top}>
        <PreferenceSwitches className={s.switches} />
      </header>
      <main id="main" tabIndex={-1} className={s.main}>
        <div className={s.card}>
          <span className={s.mark}>
            <BoardMark name={name} logoUrl={logoUrl} />
          </span>
          <h1 className={s.title}>{title}</h1>
          {description ? <p className={s.description}>{description}</p> : null}
          {children}
          {note ? <p className={s.note}>{note}</p> : null}
          {footer ? <div className={s.footer}>{footer}</div> : null}
        </div>
        {colophon ? <p className={s.colophon}>{colophon}</p> : null}
      </main>
    </div>
  );
}
