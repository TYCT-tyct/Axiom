import { type ReactNode, useState } from "react";
import { classes } from "../classes";
import { ActionButton } from "./action-button";
import s from "./compare-grid.module.css";
import { Icon } from "./icon";
import { MakerMark } from "./models-board";
import { Popover } from "./popover";
import { Tag } from "./tag";
import { TextBox } from "./text-box";

export type CompareColumn = { key: string; mark: string; name: string; id: string; href: string; removeLabel: string };
// A value in one model's column: its words, the 最便宜-like mark when it is the row's best, and a bar against the
// row's largest when the row compares amounts. No text is a model the number is missing for (「—」).
type CompareCell = { text?: ReactNode; best?: string; ratio?: number };
export type CompareRow = { key: string; label: string; note?: string; cells: readonly CompareCell[] };

// The design's series order (purple, cyan, orange, magenta) over the category colours, as the chart below uses.
const colour = (i: number) => `var(--c${[0, 1, 3, 2][i % 4]})`;
type Vars = Record<`--${string}`, string | number>;

// CompareGrid is the 对比 table: one column a model under a colour stripe that matches its line in the chart below, the
// rows in titled groups. Fewer than four models leave a column for add.
export function CompareGrid({
  columns,
  add,
  missing,
  groups,
  onRemove,
}: {
  columns: readonly CompareColumn[];
  add?: ReactNode;
  missing: string;
  groups: readonly { key: string; title: string; rows: readonly CompareRow[] }[];
  onRemove: (key: string) => void;
}) {
  const n = add ? columns.length + 1 : columns.length;
  const spare = add ? <span aria-hidden="true" /> : null;
  return (
    <div className={s.wrap}>
      <div className={s.table} style={{ "--n": n } as Vars}>
        <div className={classes(s.row, s.headRow)}>
          <span className={s.label} />
          {columns.map((column, i) => (
            <div key={column.key} className={s.column} style={{ "--sc": colour(i) } as Vars}>
              <i className={s.stripe} aria-hidden="true" />
              <span className={s.columnName}>
                <span className={s.headMark}>
                  <MakerMark name={column.mark} />
                </span>
                <a className={s.columnLink} href={column.href}>
                  {column.name}
                </a>
              </span>
              <code className={s.id}>{column.id}</code>
              <button
                type="button"
                className={s.remove}
                aria-label={column.removeLabel}
                onClick={() => onRemove(column.key)}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          {add ? <div className={s.addCell}>{add}</div> : null}
        </div>
        {groups.map((group) => (
          <div key={group.key}>
            <h3 className={s.group}>{group.title}</h3>
            {group.rows.map((row) => (
              <div key={row.key} className={s.row}>
                <span className={s.label}>
                  {row.label}
                  {row.note ? <em className={s.labelNote}>{row.note}</em> : null}
                </span>
                {row.cells.map((cell, i) => (
                  <Value key={i} cell={cell} order={i} missing={missing} />
                ))}
                {spare}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Value({ cell, order, missing }: { cell: CompareCell; order: number; missing: string }) {
  if (cell.text === undefined) {
    return <span className={classes(s.value, s.valueMissing)}>{missing}</span>;
  }
  return (
    <span className={s.value} style={{ "--sc": colour(order) } as Vars}>
      <span className={s.valueLine}>
        <span className={cell.ratio === undefined ? undefined : s.valueBig}>{cell.text}</span>
        {cell.best ? <em className={s.best}>{cell.best}</em> : null}
      </span>
      {cell.ratio === undefined ? null : (
        <i className={s.meter} aria-hidden="true">
          <i className={s.meterFill} style={{ "--w": `${(Math.max(0.02, cell.ratio) * 100).toFixed(1)}%` } as Vars} />
        </i>
      )}
    </span>
  );
}

export type CompareSet = { key: string; title: string; lede: string; marks: readonly string[]; names: string };

// CompareSets are the ready-made sets the empty compare page offers; a set our data cannot fill yet is shown with a
// 待定 tag and cannot be picked.
export function CompareSets({
  sets,
  pendingTag,
  onPick,
}: {
  sets: readonly (CompareSet & { pending?: boolean })[];
  pendingTag: string;
  onPick: (key: string) => void;
}) {
  return (
    <div className={s.sets}>
      {sets.map((set) => (
        <button
          key={set.key}
          type="button"
          className={s.set}
          aria-disabled={set.pending || undefined}
          onClick={() => (set.pending ? undefined : onPick(set.key))}
        >
          <span className={s.setMarks}>
            {set.pending ? (
              <Tag>{pendingTag}</Tag>
            ) : (
              set.marks.map((mark, i) => <MakerMark key={`${mark}${i}`} name={mark} />)
            )}
          </span>
          <b className={s.setTitle}>{set.title}</b>
          <em className={s.setLede}>{set.lede}</em>
          <span className={s.setNames}>{set.names}</span>
        </button>
      ))}
    </div>
  );
}

export type PickerOption = { id: string; mark: string; name: string; sub: string; price: string; search: string };

// ModelPicker is 加一个模型: a button that opens a searchable list of the models not yet compared (.mdpick). Enter takes
// the first match.
export function ModelPicker({
  label,
  placeholder,
  options,
  none,
  onPick,
  trigger,
}: {
  label: string;
  placeholder: string;
  options: readonly PickerOption[];
  none: (query: string) => string;
  onPick: (id: string) => void;
  trigger: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = options.filter((option) => !q || option.search.toLowerCase().includes(q));
  return (
    <Popover
      label={label}
      align="end"
      trigger={(props) => (
        <ActionButton icon="plus" {...props}>
          {trigger}
        </ActionButton>
      )}
    >
      {(close) => (
        <div className={s.picker}>
          <TextBox label={label} value={query} onChange={setQuery} placeholder={placeholder} width={324} focused />
          {shown.length ? (
            <ul className={s.options}>
              {shown.map((option) => (
                <li key={option.id}>
                  <button
                    type="button"
                    className={s.option}
                    onClick={() => {
                      close();
                      onPick(option.id);
                    }}
                  >
                    <MakerMark name={option.mark} />
                    <span className={s.optionName}>
                      <span>{option.name}</span>
                      <span className={s.optionSub}>{option.sub}</span>
                    </span>
                    <span className={s.optionPrice}>{option.price}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.none}>{none(query.trim())}</p>
          )}
        </div>
      )}
    </Popover>
  );
}
