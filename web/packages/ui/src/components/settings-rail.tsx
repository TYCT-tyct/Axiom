import { Slot } from "radix-ui";
import type { ReactNode } from "react";
import { adminBoard as a } from "../board-classes";

// A block of the column: its name, with a count beside it where there is something to count.
export function RailSection({
  title,
  count,
  toc,
  children,
}: {
  title: string;
  count?: number;
  toc?: boolean;
  children: ReactNode;
}) {
  return (
    <section>
      <h3>
        {title}
        {count ? <em className={a.num}>{count}</em> : null}
      </h3>
      {toc ? <nav className={a.adrtoc}>{children}</nav> : children}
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
    <button type="button" className={changed ? a.changedToc : a.adrt} onClick={onClick}>
      <span>{title}</span>
      <em>{note}</em>
    </button>
  );
}

// A setting changed and not submitted: its name, the old value struck out and the new one after it.
export function RailChange({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <div className={a.adrd}>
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
    <div className={a.adra}>
      <b>{title}</b>
      <span>{detail}</span>
    </div>
  );
}

// A line of the column that says there is nothing, or why.
export function RailNote({ children }: { children: ReactNode }) {
  return <p className={a.adrdn}>{children}</p>;
}

export function RailActions({ children }: { children: ReactNode }) {
  return <div className={a.adrda}>{children}</div>;
}

// RailLink lends the column's link look to the one link it holds.
export function RailLink({ children }: { children: ReactNode }) {
  return <Slot.Root className={a.adlink}>{children}</Slot.Root>;
}

// lightCard scrolls to the card of the ID and lights it for a moment.
export function lightCard(id: string) {
  const card = document.getElementById(id);
  if (!card) return;
  card.scrollIntoView({ block: "start", behavior: "smooth" });
  card.classList.add(a.adflash);
  setTimeout(() => card.classList.remove(a.adflash), 1600);
}
