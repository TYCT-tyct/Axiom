import { CopyButton, classes, IdText } from "@axiom/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { type Entry, isNew } from "./catalog";
import s from "./parts.module.css";

// The small pieces every models page shares: a maker's or line's letter square (never another company's logo), the
// 新 and 免费 marks, the section words (an explanation, a footnote) and the plain card and table a section sits in.

export function Mark({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={classes(s.mark, size === "sm" && s.sm, size === "lg" && s.lg)} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export function Badges({ entry, now }: { entry: Entry; now: Date }) {
  const { t } = useTranslation();
  return (
    <>
      {isNew(entry, now) ? <em className={s.badge}>{t("modelList.new")}</em> : null}
      {entry.free ? <em className={s.badge}>{t("modelList.free")}</em> : null}
    </>
  );
}

export const Badge = ({ children }: { children: ReactNode }) => <em className={s.badge}>{children}</em>;

// A section's sentence under its heading, and the small print under its content.
export const Lede = ({ children }: { children: ReactNode }) => <p className={s.lede}>{children}</p>;
export const Fine = ({ children }: { children: ReactNode }) => <p className={s.fine}>{children}</p>;
export const Box = ({ children, tight = false }: { children: ReactNode; tight?: boolean }) => (
  <div className={classes(s.box, tight && s.tight)}>{children}</div>
);
export const SubHead = ({ children }: { children: ReactNode }) => <h3 className={s.sub}>{children}</h3>;

// A table whose rows are laid out as a grid of the columns the caller gives (`cols`, a grid-template-columns value): the
// header row's words are small and grey, a column marked right aligns to the right.
export function Rows({
  cols,
  head,
  rows,
  right = [],
}: {
  cols: string;
  head: readonly ReactNode[];
  rows: readonly { key: string; cells: readonly ReactNode[] }[];
  right?: readonly number[];
}) {
  return (
    <table className={s.table} style={{ "--cols": cols } as Record<`--${string}`, string>}>
      <thead>
        <tr className={classes(s.row, s.head)}>
          {head.map((content, at) => (
            <th key={String(at)} scope="col" className={classes(s.cell, right.includes(at) && s.right)}>
              {content}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={s.row}>
            {row.cells.map((content, at) => (
              <td key={String(at)} className={classes(s.cell, right.includes(at) && s.right)}>
                {content}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Figures in a row: a small grey name over a value.
export function Stats({ items }: { items: readonly { key: string; label: ReactNode; value: ReactNode }[] }) {
  return (
    <dl className={s.stats}>
      {items.map((item) => (
        <div key={item.key}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// A row of the switches that drive one chart, and the word that a figure is not available yet.
export const Controls = ({ children }: { children: ReactNode }) => <div className={s.controls}>{children}</div>;
export function Pending() {
  const { t } = useTranslation();
  return <em className={s.pending}>{t("modelList.pending")}</em>;
}

// A model's ID, cut in the middle when the row has no room for it (docs/frontend.md「表格与标识符」), with the button that
// copies it whole.
export function IdCopy({ id, className }: { id: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <>
      <IdText value={id} />
      <span className={className}>
        <CopyButton text={id} label={t("modelList.copyId")} compact />
      </span>
    </>
  );
}
