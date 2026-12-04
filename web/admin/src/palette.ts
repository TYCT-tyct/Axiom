import { can, useSession } from "@axiom/app";
import type { PaletteItem, PaletteSection, ShellEntry, ShellGroup } from "@axiom/ui";
import { appearanceActions, usePreferences, useRecentPages } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import i18next from "i18next";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchesMore } from "./every-page";
import { groups, permissionsForPage, settingsGroups, settingsRoutes } from "./nav";
import { foundTargets, lookups, pagedOrder } from "./palette-found";
import { accountQuery, adminCallsQuery, paymentOrdersQuery, usersQuery } from "./queries";

type Navigation = { main: ShellGroup[]; settings?: { entry: ShellEntry; groups: ShellGroup[] } };

// The routes the design folds into a page's tabs, found by the page's name and the tab's (adPalAll's 「页面，分页」).
function useTabPages(entries: ShellEntry[]) {
  const { t } = useTranslation();
  const session = useSession();
  return [...groups, ...settingsGroups].flatMap((group) =>
    group.entries.flatMap((item) => {
      const parent = entries.find((entry) => entry.href === item.to);
      if (!parent || !can(session, item.permission)) return [];
      return (item.also ?? []).flatMap((page) =>
        page.label && permissionsForPage(page.to)?.every((permission) => can(session, permission))
          ? [
              {
                ...parent,
                href: page.to,
                label: t("shell.palette.tab", { page: parent.label, tab: t(`shell.also.${page.label}`) }),
              },
            ]
          : [],
      );
    }),
  );
}

// The common actions are the shell's own until the pages add theirs: the appearance, the language, signing out.
function useActions(signOut: () => void): PaletteItem[] {
  const { t } = useTranslation();
  const preferences = usePreferences();
  const meta = t("shell.palette.action");
  return [
    ...appearanceActions(t, preferences, (theme) => t(`shell.themes.${theme}`)),
    { key: "sign-out", label: t("shell.signOut"), meta, icon: "security", onSelect: signOut },
  ];
}

type SettingSearch = typeof import("./settings-registry").settingSearchItems;

// The registry of settings and their words are loaded when the palette is first opened, not with the first screen: the
// admin's first screen is held to a budget, and nobody searches before opening the palette.
function useSettingSearch(open: boolean): SettingSearch | undefined {
  const [search, setSearch] = useState<SettingSearch>();
  useEffect(() => {
    if (!open || search) return;
    void Promise.all([import("./settings-registry"), import("./locales/settings")]).then(([registry, words]) => {
      for (const language of ["zh", "en"] as const) {
        i18next.addResourceBundle(language, "admin", words.default[language], true);
      }
      setSearch(() => registry.settingSearchItems);
    });
  }, [open, search]);
  return search;
}

// Every registered setting by its name, to its page with the row named so that the page flashes it (adPalAll).
function useSettingItems(open: boolean): PaletteItem[] {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const search = useSettingSearch(open);
  return (search?.(t) ?? []).flatMap((setting) => {
    const page = settingsRoutes[setting.page];
    if (!permissionsForPage(page.to)?.every((permission) => can(session, permission))) return [];
    return [
      {
        key: `setting:${setting.key}`,
        label: setting.label,
        meta: t(`shell.nav.${page.nav}`),
        icon: "settings",
        keywords: setting.detail,
        onSelect: () => void navigate({ to: page.to, search: setting.search }),
      },
    ];
  });
}

// The query as it rests: the users and the orders are looked up a moment after the typing stops, not at each key.
function useResting(query: string) {
  const [resting, setResting] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setResting(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  return resting;
}

// The found section (palette-found.ts): the users the server finds by the start of their email, an order by its whole
// number and a request by its whole ID; nothing is read until the query is one of them.
function useFound(query: string): PaletteSection {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const allowed = {
    users: can(session, "users.view"),
    orders: can(session, "sites.manage"),
    calls: can(session, "calls.search"),
  };
  const asked = lookups(useResting(query), allowed);
  const users = useInfiniteQuery({ ...usersQuery({ email_prefix: asked.email }), enabled: Boolean(asked.email) });
  const site = useQuery({ ...accountQuery(session.account), enabled: Boolean(asked.recent) }).data?.site_id;
  // The orders tab's own first page (the same query), for fragments of a number.
  const recent = useInfiniteQuery({ ...paymentOrdersQuery(site ?? "", {}), enabled: Boolean(asked.recent && site) });
  const minute = useInfiniteQuery({
    ...paymentOrdersQuery(site ?? "", { since: asked.order?.since, until: asked.order?.until }),
    enabled: Boolean(asked.order && site),
  });
  const sought = pagedOrder(minute.data?.pages ?? [], asked.order?.id ?? "", minute.hasNextPage);
  const { fetchNextPage, isFetchingNextPage, isFetchNextPageError } = minute;
  // A page that failed is not asked for again: the search stops there instead of retrying in a loop.
  useEffect(() => {
    if (fetchesMore(sought.more, isFetchingNextPage, isFetchNextPageError)) void fetchNextPage();
  }, [sought.more, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  const calls = useInfiniteQuery({
    ...adminCallsQuery({ request_id: asked.request, since: asked.since }),
    enabled: Boolean(asked.request),
  });
  const targets = foundTargets(
    query,
    {
      users: users.data?.pages[0]?.data.slice(0, 5) ?? [],
      recent: recent.data?.pages[0]?.data ?? [],
      order: sought.order,
      call: calls.data?.pages[0]?.data?.[0],
    },
    allowed,
  );
  const meta = { user: t("shell.palette.user"), order: t("shell.palette.order"), request: t("shell.palette.request") };
  const icons = { user: "user", order: "wallet", request: "logs" } as const;
  return {
    label: t("shell.palette.found"),
    found: true,
    items: targets.map((target) => ({
      key: target.key,
      label: target.label,
      meta: meta[target.kind],
      icon: icons[target.kind],
      onSelect: () => void navigate({ to: target.to, search: target.search }),
    })),
  };
}

// The palette's sources (adPalItems): with no query, the recent pages, the actions, then every page; a query also
// finds the settings, the tabs' routes, and the users, orders and requests it names.
export function usePaletteSections(
  nav: Navigation,
  signOut: () => void,
  open: boolean,
  query: string,
): PaletteSection[] {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const item =
    (meta: string) =>
    (entry: ShellEntry): PaletteItem => ({
      key: entry.href,
      label: entry.label,
      meta,
      icon: entry.icon,
      onSelect: () => {
        // A tab's route carries its tab in the query, which the router takes apart.
        const url = new URL(entry.href, window.location.origin);
        void navigate({ to: url.pathname, search: Object.fromEntries(url.searchParams) });
      },
    });
  const pages = nav.main.flatMap((group) => group.entries);
  const settings = nav.settings?.groups.flatMap((group) => group.entries) ?? [];
  const all = [...pages, ...settings];
  const recent = useRecentPages(all.find((entry) => entry.current)?.href);
  const tabPages = useTabPages(all);
  const actions = useActions(signOut);
  const settingRows = useSettingItems(open);
  const found = useFound(query);
  const page = item(t("shell.palette.page"));
  return [
    {
      label: t("shell.palette.recent"),
      idle: true,
      items: recent.flatMap((href) => all.filter((entry) => entry.href === href)).map(page),
    },
    { label: t("shell.palette.actions"), idle: true, items: actions },
    { label: t("shell.palette.pages"), idle: true, items: pages.map(page) },
    { label: t("shell.palette.setting"), items: [...settings.map(item(t("shell.palette.setting"))), ...settingRows] },
    { label: t("shell.palette.pages"), items: tabPages.map(page) },
    found,
  ];
}
