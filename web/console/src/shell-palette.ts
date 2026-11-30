import { can, useSession } from "@axiom/app";
import { type GlyphName, type PaletteItem, type PaletteSection, usePreferences, useRecentPages } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { keysQuery } from "./queries";

// A page the palette can open: where it is, its name, and what the session must hold to open it.
export type PalettePage = { to: string; label: string; icon: GlyphName; permission?: string };

// The common actions are the shell's own, as the admin's: the appearance, the language, topping up and signing out.
function useActions(signOut: () => void): PaletteItem[] {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const meta = t("shell.palette.action");
  return [
    ...preferences.themes
      .filter((theme) => theme !== preferences.theme)
      .map((theme) => ({
        key: `theme:${theme}`,
        label: t("shell.palette.themeTo", { theme: t(`shell.palette.themes.${theme}`) }),
        meta,
        icon: "appearance" as const,
        onSelect: () => preferences.chooseTheme(theme),
      })),
    {
      key: "language",
      label: preferences.other.name,
      meta,
      icon: "link",
      keywords: t("shell.palette.language"),
      onSelect: preferences.other.choose,
    },
    ...(can(session, "balance.view")
      ? [
          {
            key: "top-up",
            label: t("shell.palette.topUp"),
            meta,
            icon: "wallet" as const,
            onSelect: () => navigate({ to: "/balance" }),
          },
        ]
      : []),
    { key: "sign-out", label: t("shell.palette.signOut"), meta, icon: "security", onSelect: signOut },
  ];
}

// The account's keys by name, to the keys page narrowed to the name. They are asked for when the palette is first
// opened, not with the first screen, and only by a session that may list keys.
function useKeyItems(open: boolean): PaletteItem[] {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const keys = useInfiniteQuery({ ...keysQuery(), enabled: open && can(session, "api_keys.view") });
  return (keys.data?.pages ?? [])
    .flatMap((page) => page.data)
    .map((key) => ({
      key: `key:${key.id}`,
      label: key.name,
      meta: t("shell.palette.key"),
      icon: "keys",
      keywords: `${key.prefix}${key.last4}`,
      onSelect: () => void navigate({ to: "/keys", search: { name: key.name } }),
    }));
}

// The palette's sources: with no query, the recent pages, the actions, then every page the session may open; a query
// also finds keys by name.
export function usePaletteSections(
  pages: PalettePage[],
  current: string | undefined,
  signOut: () => void,
  open: boolean,
): PaletteSection[] {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const opened = pages.filter((page) => page.permission === undefined || can(session, page.permission));
  const recent = useRecentPages(current);
  const page = (entry: PalettePage): PaletteItem => ({
    key: entry.to,
    label: entry.label,
    meta: t("shell.palette.page"),
    icon: entry.icon,
    onSelect: () => void navigate({ to: entry.to }),
  });
  return [
    {
      label: t("shell.palette.recent"),
      idle: true,
      items: recent.flatMap((to) => opened.filter((entry) => entry.to === to)).map(page),
    },
    { label: t("shell.palette.actions"), idle: true, items: useActions(signOut) },
    { label: t("shell.palette.pages"), idle: true, items: opened.map(page) },
    { label: t("shell.palette.keys"), items: useKeyItems(open) },
  ];
}
