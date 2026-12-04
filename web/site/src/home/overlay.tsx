import { type ReactNode, useEffect, useRef } from "react";
import s from "./overlay.module.css";

// Overlay is a modal over the website's pages on the native <dialog>, which keeps focus inside, makes the page behind
// inert and gives focus back to what had it when it closes. Escape and a press on the dim around it close it through
// onClose. look is its place: the search panel (in the middle near the top; a sheet up from the bottom on a phone),
// the phone's menu sheet, or a dialog in the middle.
export function Overlay({
  open,
  onClose,
  label,
  look,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  look: "search" | "sheet" | "dialog";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a press on the dim closes it; the keyboard's Escape is the cancel event
    <dialog
      ref={ref}
      className={s.overlay}
      data-look={look}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      {open ? children : null}
    </dialog>
  );
}
