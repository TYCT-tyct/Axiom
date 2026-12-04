import { Slot } from "radix-ui";
import type { ReactNode } from "react";
import { classes } from "../classes";
import s from "./settings-rail.module.css";

// The body of a settings page and the column beside it (.adsl, .adslm and .adrail in AxAdmin.dc.html): the page's cards in
// a column at most 840 wide, and, on a computer, the column of what the page is, what is not yet submitted and what was
// last changed, 264 wide, the whole at most 1120. Below 1100px the column is not shown. The words in the column are the
// page's, passed as children and props.
export function SettingsFrame({
  rail,
  railLabel,
  children,
}: {
  rail: ReactNode;
  railLabel: string;
  children: ReactNode;
}) {
  return (
    <div className={s.layout}>
      <div className={s.main}>{children}</div>
      <aside className={s.rail} aria-label={railLabel}>
        {rail}
      </aside>
    </div>
  );
}

// A block of the column: its name, with a count beside it where there is something to count.
export function RailSection({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className={s.section}>
      <h3 className={s.heading}>
        {title}
        {count ? <em className={s.count}>{count}</em> : null}
      </h3>
      {children}
    </section>
  );
}

// A card of the page in the column: its name and where it stands, which scrolls to the card when pressed.
export function RailTocItem({
  title,
  note,
  changed,
  onClick,
}: {
  title: string;
  note: string;
  changed: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={classes(s.toc, changed && s.changed)} onClick={onClick}>
      <span className={s.name}>{title}</span>
      <em className={s.note}>{note}</em>
    </button>
  );
}

// A setting changed and not submitted: its name, the old value struck out and the new one after it.
export function RailChange({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <div className={s.change}>
      <b>{label}</b>
      <span>
        {before === "" ? null : <s>{before}</s>}
        {before === "" ? null : " → "}
        {after}
      </span>
    </div>
  );
}

// An entry of the audit log: what was done, and by whom and when.
export function RailEntry({ title, detail }: { title: string; detail: ReactNode }) {
  return (
    <div className={s.entry}>
      <b>{title}</b>
      <span>{detail}</span>
    </div>
  );
}

// A line of the column that says there is nothing, or why.
export function RailNote({ children }: { children: ReactNode }) {
  return <p className={s.none}>{children}</p>;
}

export function RailActions({ children }: { children: ReactNode }) {
  return <div className={s.actions}>{children}</div>;
}

// RailLink lends the column's link look to the one link it holds.
export function RailLink({ children }: { children: ReactNode }) {
  return <Slot.Root className={s.link}>{children}</Slot.Root>;
}

// lightCard scrolls to the card of the ID and lights it for a moment.
export function lightCard(id: string) {
  const card = document.getElementById(id);
  if (!card) return;
  card.scrollIntoView({ block: "start", behavior: "smooth" });
  card.classList.add(s.flash as string);
  setTimeout(() => card.classList.remove(s.flash as string), 1600);
}
