import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../format";
import { ActionButton } from "./action-button";
import s from "./selection.module.css";

// Selection is what a table's ticks picked (the admin's adPk), by row key. It belongs to one page of one table: reset
// names that page (a tab, a filter the server applies), and a change of it starts again from nothing, as the design's
// 换页时清空 asks.
export type Selection = {
  keys: ReadonlySet<string>;
  toggle: (key: string) => void;
  set: (keys: readonly string[], on: boolean) => void;
  clear: () => void;
};

const none: ReadonlySet<string> = new Set();

export function useSelection(reset: unknown): Selection {
  const [state, setState] = useState({ reset, keys: none });
  // A change of page drops what was picked, in the render that sees it (React's state from props), so going back to
  // a page finds nothing picked rather than what was picked there before; this render already reads nothing.
  const moved = !Object.is(state.reset, reset);
  if (moved) setState({ reset, keys: none });
  const keys = moved ? none : state.keys;
  const update = (change: (keys: Set<string>) => void) =>
    setState((prev) => {
      const next = new Set(Object.is(prev.reset, reset) ? prev.keys : none);
      change(next);
      return { reset, keys: next };
    });
  return {
    keys,
    toggle: (key) => update((next) => void (next.has(key) ? next.delete(key) : next.add(key))),
    set: (list, on) => update((next) => list.forEach((key) => void (on ? next.add(key) : next.delete(key)))),
    clear: () => update((next) => next.clear()),
  };
}

// The state of a tick over several rows: none, some (a dash) or all of them picked.
export const pickedOf = (selection: Selection, keys: readonly string[]): boolean | "mixed" => {
  const n = keys.filter((key) => selection.keys.has(key)).length;
  return n === 0 ? false : n === keys.length ? true : "mixed";
};

// SelectBox is the design's tick (.adck2): a 16px box with a check, or a dash when only some of its rows are picked,
// whose press area is 32px (44px on a phone). It is a button with the checkbox role, as a row's own press opens it.
export function SelectBox({
  checked,
  label,
  onChange,
  disabled = false,
}: {
  checked: boolean | "mixed";
  label: string;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the board draws its box, and the press area around it, on a button; aria-checked carries the state, mixed included.
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={s.box}
      disabled={disabled}
      onClick={onChange}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={checked === "mixed" ? "M4.5 8h7" : "m4 8.5 2.5 2.5L12 5.5"} />
      </svg>
    </button>
  );
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

// SelectionBar floats at the bottom of the page while a table has rows picked (the admin's adBulk): how many are
// picked, what can be done to them, and 清除. Escape clears too, unless a dialog or a drawer is open or the key is
// typed in a field, where Escape is theirs. On a phone it spans the width above the bottom entries, its buttons 44px.
export function SelectionBar({
  selection,
  unit,
  children,
}: {
  selection: Selection;
  unit: string;
  children: ReactNode;
}) {
  const { t } = useTranslation("common");
  const format = useFormat();
  const count = selection.keys.size;
  const { clear } = selection;
  useEffect(() => {
    if (count === 0) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || typing(event.target)) return;
      if (document.querySelector("dialog[open]")) return;
      clear();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [count, clear]);
  if (count === 0) return null;
  return (
    <section className={s.bar} aria-label={t("selection.region", { unit })}>
      <span className={s.count}>
        <b>{format.number(count)}</b> {t("selection.picked", { unit })}
      </span>
      <span className={s.actions}>{children}</span>
      <ActionButton variant="gho" size="sm" onClick={clear}>
        {t("selection.clear")}
      </ActionButton>
    </section>
  );
}
