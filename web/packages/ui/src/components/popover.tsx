import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { board } from "../board-classes";
import { classes } from "../classes";
import { motion } from "../motion";
import { usePresence } from "../presence";
import s from "./popover.module.css";

export type TriggerProps = {
  ref: RefObject<HTMLButtonElement | null>;
  id: string;
  onClick: () => void;
  "aria-haspopup": "dialog" | "menu";
  "aria-expanded": boolean;
  "aria-controls"?: string;
};

const focusable = '[role^="menuitem"], button:not(:disabled), [href], input:not(:disabled), select, textarea';

// Popover opens a panel under its trigger (.pw/.pm/.pm.r/.pm.open from AxApp/regions.css). The panel takes focus when
// it opens; Esc closes it and gives focus back to the trigger; a press outside or focus leaving it closes it. A sheet
// panel rises from the bottom of the window on a phone, as wide as the other sheets there.
export function Popover({
  label,
  role = "dialog",
  align = "start",
  sheet = false,
  trigger,
  onPanelKeyDown,
  children,
}: {
  label: string;
  role?: "dialog" | "menu";
  align?: "start" | "end";
  sheet?: boolean;
  trigger: (props: TriggerProps) => ReactNode;
  onPanelKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  // a sheet sinks for as long as a drawer leaves; the other panels go in 120ms
  const panelState = usePresence(open, sheet ? motion.ms.base : motion.ms.hover);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  useOutsidePress(open, root, () => setOpen(false));
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>(focusable)?.focus();
  }, [open]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys and focus are the trigger's and the panel's, caught here.
    <div
      ref={root}
      className={classes(board.pw, s.root)}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
      onBlur={(event) => {
        if (open && !root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {trigger({
        ref: button,
        id: `${id}-trigger`,
        onClick: () => setOpen((was) => !was),
        "aria-haspopup": role,
        "aria-expanded": open,
        "aria-controls": open ? `${id}-panel` : undefined,
      })}
      {panelState.mounted ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: the role is menu or dialog, both interactive.
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: menu and dialog both take a label.
        <div
          ref={panel}
          id={`${id}-panel`}
          role={role}
          aria-label={label}
          className={classes(
            board.pm,
            board.open,
            align === "end" && board.r,
            s.panel,
            align === "end" && s.end,
            sheet && s.sheet,
            panelState.leaving && s.leaving,
          )}
          inert={panelState.leaving || undefined}
          onKeyDown={onPanelKeyDown}
        >
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

function useOutsidePress(open: boolean, root: RefObject<HTMLElement | null>, onOutside: () => void) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const press = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        onOutside();
      }
    };
    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, [open, root, onOutside]);
}
