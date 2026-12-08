import { type ReactNode, useId } from "react";
import { board } from "../board-classes";
import { classes } from "../classes";
import { Glyph, type GlyphName } from "./glyph";
import s from "./segmented-control.module.css";

// SegmentedControl is a choice among a few options (.qseg from AxApp/regions.css), as radio buttons in a named group:
// arrow keys move the choice and a screen reader announces the group and the chosen option. An option shown as an icon
// keeps its words for a reader.
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  // mark is a small picture drawn before the visible label, as the board's appearance choices carry theirs
  options: readonly { value: T; label: string; icon?: GlyphName; mark?: ReactNode }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  const chosen = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={classes(board.qseg, s.track)}
      style={{ "--n": options.length, "--i": chosen } as Record<`--${string}`, number>}
    >
      <i aria-hidden="true" className={s.thumb} />
      {options.map((option) => (
        <label key={option.value} className={s.option} title={option.icon ? option.label : undefined}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className={s.input}
          />
          {option.mark}
          {option.icon ? <Glyph name={option.icon} selected={option.value === value} /> : null}
          <span className={option.icon ? s.hidden : undefined}>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
