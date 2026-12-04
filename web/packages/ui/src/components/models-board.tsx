import { type ReactNode, useId, useState } from "react";
import { classes } from "../classes";
import { Icon } from "./icon";
import s from "./models-board.module.css";
import { Tag } from "./tag";

type Vars = Record<`--${string}`, string | number>;

// ModelsBoard is one of the models pages that is not the list or a model's page (线路, 发现, 对比, the rankings, 评测):
// the title with a sentence on where its numbers come from, the page's content, and the feedback line at its end. With
// side it has the list's filter column on the left (from 1100px; narrower, nearSide stands under the title instead).
export function ModelsBoard({
  title,
  lede,
  actions,
  side,
  nearSide,
  foot,
  children,
}: {
  title: string;
  lede: string;
  actions?: ReactNode;
  side?: ReactNode;
  nearSide?: ReactNode;
  foot: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={classes(s.page, side !== undefined && s.sided)}>
      {side === undefined ? null : <aside className={s.side}>{side}</aside>}
      <div className={s.main}>
        <div className={s.head}>
          <div>
            <h1 className={s.title}>{title}</h1>
            <p className={s.lede}>{lede}</p>
          </div>
          {actions ? <div className={s.actions}>{actions}</div> : null}
        </div>
        {nearSide ? <div className={classes(s.near, s.filters)}>{nearSide}</div> : null}
        {children}
        {foot}
      </div>
    </div>
  );
}

// BoardSection is a titled part of a board page (.mdrs) with its controls (a segmented choice) on the right.
export function BoardSection({
  title,
  lede,
  controls,
  children,
}: {
  title: string;
  lede?: string;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={s.section} aria-labelledby={id}>
      <div className={s.sectionHead}>
        <div>
          <h2 id={id} className={s.sectionTitle}>
            {title}
          </h2>
          {lede ? <p className={s.sectionLede}>{lede}</p> : null}
        </div>
        {controls ? <div className={s.actions}>{controls}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function BoardNote({ children }: { children: ReactNode }) {
  return <p className={s.note}>{children}</p>;
}

export function BoardCard({ children }: { children: ReactNode }) {
  return <div className={s.card}>{children}</div>;
}

// MakerMark is the letter square that stands for a maker or a line (.mdmk): their first letter, never their logo.
export function MakerMark({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span className={classes(s.mark, large && s.markLarge)} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

// MarkedName is a mark, a name and a line under it (.mdlnm); a long name wraps rather than being cut.
export function MarkedName({ mark, name, sub }: { mark: string; name: ReactNode; sub?: ReactNode }) {
  return (
    <span className={s.name}>
      <MakerMark name={mark} />
      <span className={s.nameText}>
        <span className={s.nameMain}>{name}</span>
        {sub ? <span className={s.nameSub}>{sub}</span> : null}
      </span>
    </span>
  );
}

// MeterBar is a horizontal bar against the largest of its list (.mdhb), in a category colour (0…4), growing from the
// left with a delay by its place in the list.
export function MeterBar({ ratio, colour = 0, order = 0 }: { ratio: number; colour?: number; order?: number }) {
  const width = Math.min(100, Math.max(1.5, ratio * 100));
  return (
    <span className={s.bar} aria-hidden="true">
      <i
        className={s.fill}
        style={{ "--w": `${width.toFixed(1)}%`, "--fc": `var(--c${colour % 5})`, "--k": order } as Vars}
      />
    </span>
  );
}

// Change says how a figure moved on the week before (.mdchg): words given by the page, quiet when flat or down.
export function Change({ kind, children }: { kind: "up" | "down" | "flat" | "new"; children: ReactNode }) {
  return (
    <em
      className={classes(
        s.change,
        (kind === "down" || kind === "flat") && s.changeQuiet,
        kind === "new" && s.changeNew,
      )}
    >
      {children}
    </em>
  );
}

export function MoreButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={s.more} onClick={onClick}>
      {children}
    </button>
  );
}

export function BoardStats({ items }: { items: readonly { key: string; label: string; value: ReactNode }[] }) {
  return (
    <dl className={s.stats}>
      {items.map((item) => (
        <div key={item.key} className={s.stat}>
          <dt className={s.statLabel}>{item.label}</dt>
          <dd className={s.statValue}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// Pending stands where a figure has no source yet: a 待定 tag and why, never a made-up number.
export function Pending({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <div className={s.pending}>
      <Tag>{tag}</Tag>
      <p className={s.pendingText}>{children}</p>
    </div>
  );
}

export function BoardEmpty({ text, actions }: { text: string; actions: ReactNode }) {
  return (
    <div className={s.empty}>
      <p className={s.emptyText}>{text}</p>
      <div className={s.emptyActions}>{actions}</div>
    </div>
  );
}

// BoardFoot is the line every models page ends with: where to say a number is wrong, and the copyright.
export function BoardFoot({ children, end }: { children: ReactNode; end: string }) {
  return (
    <footer className={s.foot}>
      <p className={s.footText}>{children}</p>
      <span>{end}</span>
    </footer>
  );
}

// FilterGroup is a titled group of the filter column (.mdfg), folded with its chosen count beside the title.
export function FilterGroup({
  title,
  chosen,
  open: initiallyOpen = true,
  children,
}: {
  title: string;
  chosen: number;
  open?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  return (
    <div className={s.group}>
      <button
        type="button"
        className={s.groupHead}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>
          {title} {chosen ? <span className={s.groupCount}>{chosen}</span> : null}
        </span>
        <span className={classes(s.chevron, open && s.chevronOpen)}>
          <Icon name="down" />
        </span>
      </button>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </div>
  );
}

// FilterCheck is one option of a filter group (.mdck): a tick, its words, and how many it would keep.
export function FilterCheck({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={classes(s.check, count === 0 && !checked && s.checkZero)}>
      <input
        type="checkbox"
        className={s.input}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <i className={classes(s.box, checked && s.boxOn)} aria-hidden="true">
        {checked ? <Icon name="check" /> : null}
      </i>
      <span className={s.checkLabel}>{label}</span>
      <em className={s.checkCount}>{count}</em>
    </label>
  );
}

// Uptime is a figure of availability with one cell for each of the last days (.mdu7): a bad day stands out.
export function Uptime({ text, days }: { text: string; days: readonly boolean[] }) {
  return (
    <span className={s.uptime}>
      {text}
      <span className={s.days} aria-hidden="true">
        {days.map((bad, i) => (
          <i key={i} className={classes(s.day, bad && s.dayBad)} />
        ))}
      </span>
    </span>
  );
}
