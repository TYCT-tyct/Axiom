import { useEffect, useState } from "react";
import type { usePreferences } from "./board-shell";
import type { GlyphName } from "./glyph";

// One thing the palette can open or do. meta says what kind of thing it is (页面, 设置, 操作) or where it is; keywords
// are more words it is found by.
export type PaletteItem = {
  key: string;
  label: string;
  meta?: string;
  icon?: GlyphName;
  keywords?: string;
  onSelect: () => void;
};

// A source of items. With an empty query the palette lists the sources marked idle, in order, under their labels (the
// board's 最近看过, then the common actions, then the pages); a query searches every source. A found source has
// already looked the query up itself (the users, orders and requests a server finds), so its items are listed as they
// are, after the ones the query matches here.
export type PaletteSection = { label: string; items: readonly PaletteItem[]; idle?: boolean; found?: boolean };

export type CommandPaletteText = {
  label: string;
  placeholder: string;
  empty: (query: string) => string;
  move: string;
  open: string;
  close: string;
};

// The apps' translate functions are typed by their own messages, which this package does not have: a shell passes its own,
// and the palette's keys (shell.palette.*) are looked up in it by name.
type AppTranslate = (key: never, options?: never) => unknown;
type Say = (key: string, options?: object) => string;

// The actions both shells give: the other themes, and the other language.
export function appearanceActions(
  translate: AppTranslate,
  preferences: ReturnType<typeof usePreferences>,
  themeName: (theme: ReturnType<typeof usePreferences>["themes"][number]) => string,
): PaletteItem[] {
  const t = translate as Say;
  const meta = t("shell.palette.action");
  return [
    ...preferences.themes
      .filter((theme) => theme !== preferences.theme)
      .map((theme) => ({
        key: `theme:${theme}`,
        label: t("shell.palette.themeTo", { theme: themeName(theme) }),
        meta,
        icon: "appearance" as const,
        onSelect: () => preferences.chooseTheme(theme),
      })),
    {
      key: "language",
      label: preferences.other.name,
      meta,
      icon: "link" as const,
      keywords: t("shell.palette.language"),
      onSelect: preferences.other.choose,
    },
  ];
}

// The apps word the palette alike, under shell.palette in their own messages.
export function paletteText(translate: AppTranslate): CommandPaletteText {
  const t = translate as Say;
  return {
    label: t("shell.palette.label"),
    placeholder: t("shell.palette.placeholder"),
    empty: (query) => t("shell.palette.empty", { query }),
    move: t("shell.palette.move"),
    open: t("shell.palette.open"),
    close: t("shell.palette.close"),
  };
}

// useRecentPages lists the pages the last few navigations left, newest first, the open one aside (adGo's S.recent).
export function useRecentPages(current: string | undefined) {
  const [recent, setRecent] = useState<string[]>([]);
  const [last, setLast] = useState(current);
  if (current !== last) {
    setLast(current);
    if (last) setRecent((was) => [last, ...was.filter((href) => href !== last && href !== current)].slice(0, 4));
  }
  return recent.filter((href) => href !== current).slice(0, 3);
}

// useHotkey opens and closes the palette with ⌘K or Ctrl K from anywhere on the page.
function usePaletteHotkey(open: boolean, onOpenChange: (open: boolean) => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const press = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      onOpenChange(!open);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [open, onOpenChange, enabled]);
}

// usePaletteState is the palette's open state with its shortcut, and whether it has ever been opened: the app renders the
// palette, which is code loaded when needed, only from then on. The shortcut is the app's rather than the palette's so
// that the first press is not lost while that code loads.
export function usePaletteState() {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const change = (next: boolean) => {
    setOpen(next);
    if (next) setOpened(true);
  };
  usePaletteHotkey(open, change);
  return { open, opened, change };
}
