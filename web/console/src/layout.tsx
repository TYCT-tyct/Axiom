import "@axiom/boards/AxApp/regions.css";
import { can, Gate, NewVersionNotice, SignOutError, useSession, useSignOut } from "@axiom/app";
import { useWaiting } from "@axiom/app/tanstack";
import Wide from "@axiom/boards/AxApp/regions/Shell";
import wideEn from "@axiom/boards/AxApp/regions/Shell.en";
import wideZh from "@axiom/boards/AxApp/regions/Shell.zh";
import Phone from "@axiom/boards/AxAppPhone/regions/Shell";
import phoneEn from "@axiom/boards/AxAppPhone/regions/Shell.en";
import phoneZh from "@axiom/boards/AxAppPhone/regions/Shell.zh";
import { arrivedWhole } from "@axiom/fx";
import { siteQuery } from "@axiom/login";
import {
  AccountMenu,
  BoardMark,
  BoardShell,
  CommandPalette,
  externalLink,
  followSystem,
  type GlyphName,
  LanguageToast,
  LoadingSlot,
  NavFold,
  NavMenus,
  Notice,
  paletteText,
  pressBoardButton,
  searchKeys,
  useBoardMedia,
  useFormat,
  useKeptPage,
  usePreferences,
  watchSelection,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, type LinkProps, Outlet, useLocation, useMatchRoute, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type AnchorHTMLAttributes, type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWide } from "./board";
import { phoneWidth } from "./board-interaction";
import { helpLinkValues } from "./help-links";
import { InboxBell } from "./inbox-bell";
import { balanceQuery, modelsQuery, usageStatisticsQuery } from "./queries";
import { type PalettePage, usePaletteSections } from "./shell-palette";
import { historyDays, runway } from "./shell-runway";

// The pages the shell links to, by the board's page key: the address, what the session must hold to open it, and the
// other addresses the same entry stands for. The board's other entries are not built yet (#816); the workspaces page is
// reached from the settings page, as the board's workspace level needs team spaces.
const pages = {
  ov: { to: "/" },
  usage: { to: "/usage", permission: "calls.view" },
  logs: { to: "/calls", permission: "calls.view" },
  keys: { to: "/keys", permission: "api_keys.view" },
  mkeys: { to: "/management-keys", permission: "api_keys.view" },
  presets: { to: "/request-presets", permission: "api_keys.view" },
  route: { to: "/routing-presets", permission: "api_keys.view" },
  plugins: { to: "/plugins", permission: "api_keys.view" },
  byok: { to: "/provider-keys", permission: "api_keys.view" },
  observe: { to: "/observability", permission: "calls.view" },
  bill: { to: "/balance", permission: "balance.view", under: ["/redeem", "/orders", "/statement"] },
  profile: { to: "/settings", under: ["/workspaces"] },
  security: { to: "/security" },
  notify: { to: "/notifications" },
  prefs: { to: "/preferences" },
  models: { to: "/models" },
} satisfies Record<string, { to: LinkProps["to"] & string; permission?: string; under?: string[] }>;
type Page = keyof typeof pages;
const keys = Object.keys(pages) as Page[];
// On these the sidebar shows the account's entries, with a way back, as the board's account level does.
const account: Page[] = ["profile", "security", "notify", "prefs"];

// The board's own state classes for the personal space, as it draws it; only the level and the page vary here.
const drawn = "spP woP wa2 rw tx0 tm1 ap0 lf0 wsk0 nks0 cz0 ck0 ct1 den0 kp0 yrc0 pico0";

// The shell's departures from the drawing, which the regions leave to the page (packages/boards/manifest/shell.ts). The document
// scrolls, not the board's fixed frame (port design §3.3): the bar sticks to the top, the sidebar below it (56px is the
// bar), the phone's tabs to the bottom, and the phone's popovers are sheets at the bottom of the window. The board's
// width gives way to the window's, and the console's font stacks, whose Chinese faces are cut for its pages, replace
// the drawing's; tokens.css carries the colours. The pages not ported yet bring their own padding. Set inline, these
// outrank the board's rules. What is not built (#816) is hidden (board-shell.module.css), and the bar keeps the places
// of its unbuilt buttons.
const frame = {
  vars: "width: auto; font-family: var(--family-ui)",
  appStyle: "position: relative; inset: auto; min-height: 100dvh",
  barStyle: "position: sticky; top: 0; background: var(--page)",
  mainStyle: "overflow: visible; flex: 1 0 auto",
  bodyStyle: "flex: 1 0 auto",
  sidebarStyle: "position: sticky; top: 56px; height: calc(100dvh - 56px)",
  panelStyle: "overflow: clip",
  monoStyle: "font-family: var(--family-mono)",
  sheetStyle: "position: fixed",
  tabsStyle: "position: sticky; bottom: 0",
  unbuilt: true,
  placeholder: "visibility: hidden",
  // An entry the board draws as a <div> or <a> without an address, given a button's role: Enter and Space press it.
  press: pressBoardButton,
};
const frameStyle = "overflow: clip; min-height: 100dvh";

// Each of the sidebar's panels draws its selection as one block that slides to the entry the board marks .on
// (POLISH.md「换页」, the board's axSelRun); the phone's board has no sidebar.
function watchSidebar(root: Element | null) {
  const stops = [...(root?.querySelectorAll<HTMLElement>(".qsl > .qpn") ?? [])].map((panel) =>
    watchSelection(panel, ".ni.on"),
  );
  return () => {
    for (const stop of stops) stop();
  };
}

// The router's link where the board draws an <a>: it marks the current page with aria-current and loads the page's
// chunk when pointed at.
function RouterLink({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const outside = externalLink(href);
  if (outside) return <a href={href} {...outside} {...props} />;
  return <Link to={href} activeOptions={{ exact: href === "/" }} {...props} />;
}

function usePage(): Page | undefined {
  const matchRoute = useMatchRoute();
  return keys.find((key) => {
    const page: { to: string; under?: string[] } = pages[key];
    return [page.to, ...(page.under ?? [])].some((to) => matchRoute({ to, fuzzy: to !== "/" }));
  });
}

const popovers = ["bal", "help", "inbox", "me", "more", "sps"] as const;
type Popover = (typeof popovers)[number];

// One popover is open at a time, on the page it was opened on: following a link closes it. A press outside every
// popover and its button closes it; Escape closes it and hands focus back to its button.
function usePopover() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const [state, setState] = useState<{ name: Popover; at: string } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = state?.at === pathname ? state.name : null;
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target as Element).closest('[data-shell="popover"], [aria-expanded]')) setState(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setState(null);
        opener.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const toggle = (name: Popover) => (event: SyntheticEvent) => {
    opener.current = event.currentTarget as HTMLElement;
    setState(open === name ? null : { name, at: pathname });
  };
  return {
    ...Object.fromEntries(popovers.map((name) => [`pop_${name}`, open === name ? "open" : ""])),
    balanceOpen: open === "bal",
    helpOpen: open === "help",
    inboxOpen: open === "inbox",
    meOpen: open === "me",
    moreOpen: open === "more",
    spsOpen: open === "sps",
    // The space switch lists the personal space, which is the one open: choosing it closes the list.
    spSet0: () => setState(null),
    moreC: open === "more" ? "on" : "",
    oBal: toggle("bal"),
    oHelp: toggle("help"),
    oInbox: toggle("inbox"),
    oMe: toggle("me"),
    oMore: toggle("more"),
    segA: toggle("sps"),
    // the account menu closes itself when a language is picked in it
    closeMe: () => {
      setState(null);
      opener.current?.focus();
    },
  };
}

// An amount as the board sets it in the balance popover: the currency, the whole units large, the fraction small.
function parts(money: string) {
  const [, currency = "", whole = money, fraction = ""] = /^(.*?)(\d[\d,]*)(\.\d+.*)?$/.exec(money) ?? [];
  return { balanceCurrency: currency, balanceWhole: whole, balanceFraction: fraction };
}

// CallsPaused says before a key is refused that the account's calls are paused; the session names it, and the reason
// stays with the staff (docs/domains/accounts.md「停用与注销」).
function CallsPaused() {
  const { t } = useTranslation();
  return useSession().calls_paused ? <Notice>{t("shell.callsPaused")}</Notice> : null;
}

export function Layout() {
  const { t } = useTranslation();
  const site = useQuery(siteQuery);
  // One sign-out for the menu's button and the notice that says it failed.
  const signOut = useSignOut();
  const waiting = useWaiting();
  const notices = (
    <>
      <NewVersionNotice />
      <CallsPaused />
      <SignOutError error={signOut.error} />
    </>
  );
  return (
    <Gate stage="member">
      <BoardShell
        banner={notices}
        forbiddenHint={t("forbiddenHint")}
        brandColor={site.data?.brand_color}
        waiting={waiting}
      >
        <ConsoleShell
          name={site.data?.name}
          logoUrl={site.data?.logo_url}
          signOut={() => signOut.isPending || signOut.mutate()}
        >
          <LoadingSlot>
            <Outlet />
          </LoadingSlot>
        </ConsoleShell>
      </BoardShell>
    </Gate>
  );
}

// The entries of the bar, sidebar, tabs and menus: where each leads, whether the session may open it, which is current,
// and whether the sidebar shows the account's entries.
function usePageValues() {
  const session = useSession();
  const navigate = useNavigate();
  const page = usePage();
  const level = page && account.includes(page) ? "M" : "P";
  const email = session.user.email;
  return {
    level: `lv${level} pg-${page ?? "none"}`,
    // Ported board pages (like usage) keep the shell's own board padding and width; other pages bring their own padding from their modules.
    pagesStyle: page === "usage" ? "" : "padding: 0; max-width: none",
    ...Object.fromEntries(
      keys.flatMap((key) => {
        const { to, permission }: { to: string; permission?: string } = pages[key];
        return [
          [`to_${key}`, to],
          [`hide_${key}`, permission !== undefined && !can(session, permission)],
          [`sn_${key}`, key === page ? "on" : ""],
        ];
      }),
    ),
    meOn: level === "M" ? "on" : "",
    meBack: () => navigate({ to: "/" }),
    payOpen: () => navigate({ to: "/balance" }),
    meN: email.split("@")[0],
    meI: email.slice(0, 1).toUpperCase(),
    meC: 0,
  };
}

// The account menu (AccountMenu, which the website's bar shares): who is signed in, the account's pages, the language
// and the appearance, signing out. The menu's popover is the board's; what is in it is the shared component's.
function useAccountMenu(open: boolean, close: () => void, signOut: () => void, ask: string | undefined) {
  const { i18n } = useTranslation();
  // the account's pages by the names the board's sidebar gives them on its account level
  const words = i18n.language === "en" ? wideEn : wideZh;
  const names = {
    profile: words.mb94d13a45e,
    security: words.mdfe0487d70,
    notify: words.m4b6ded8a7f,
    prefs: words.m81e531c3b1,
  };
  const email = useSession().user.email;
  const page = usePage();
  const { dark } = usePreferences();
  return (
    <AccountMenu
      open={open}
      user={{ initial: email.slice(0, 1).toUpperCase(), name: email.split("@")[0] ?? email, email }}
      entries={account.map((key) => ({
        href: pages[key].to,
        label: names[key as keyof typeof names],
        icon: named[key].icon,
        current: key === page,
      }))}
      link={RouterLink}
      ask={ask}
      dark={dark}
      onClose={close}
      // the menu stays open while signing out, so a sign-out that failed (its notice says so) can be pressed again
      onSignOut={signOut}
    />
  );
}

// The wide sidebar folds below 1024px until the person unfolds it.
function useSidebarValues() {
  const { t } = useTranslation();
  const wide = useWide();
  const [collapsed, setCollapsed] = useState<boolean>();
  const folded = collapsed ?? !wide;
  return {
    cold: folded ? "cold" : "",
    tgCol: () => setCollapsed(!folded),
    sidebarOpen: !folded,
    colT: folded ? t("shell.expand") : t("shell.collapse"),
  };
}

// The balance as the bar shows it, or what stands in for it while it loads or when it cannot be read.
function useBalanceText() {
  const { t } = useTranslation();
  const session = useSession();
  const format = useFormat();
  const balance = useQuery({ ...balanceQuery, enabled: can(session, "balance.view") });
  const shown = balance.isError
    ? t("shell.balanceUnavailable")
    : balance.data
      ? format.money(balance.data.available)
      : "—";
  return { balance: shown, ...parts(shown) };
}

// The help entry drawn but not built (#816): there is no way to report a problem yet. It says so and does not answer.
const unbuilt: string[] = ["me0b97e179f"];

const hourMs = 3_600_000;

// The balance popover's runway and the timeline under it, from the balance and the last days' spend in the usage
// rollups. Asked for once the popover has been opened, not with the first screen; the line and the timeline are left
// out when there is no spend to go by, or its history is still being filled in. The board's words for them are replaced
// by the computed ones, which `labels` carries by the board's own keys.
function useRunway(open: boolean) {
  const { t } = useTranslation();
  const format = useFormat();
  return runwayParts(useSpendHistory(open), format, t);
}

// The balance and the last days' spend, once the popover has been opened and the session may see both.
function useSpendHistory(open: boolean) {
  const session = useSession();
  const [asked, setAsked] = useState(false);
  if (open && !asked) setAsked(true);
  const allowed = asked && can(session, "balance.view") && can(session, "calls.view");
  const balance = useQuery({ ...balanceQuery, enabled: allowed });
  const until = Math.floor(Date.now() / hourMs) * hourMs;
  const since = new Date(until - historyDays * 24 * hourMs).toISOString();
  const statistics = useQuery(
    usageStatisticsQuery({ since, until: new Date(until).toISOString(), granularity: "day" }, allowed),
  );
  const available = balance.data?.available;
  return {
    available,
    spend: statistics.data?.totals?.find((total) => total.spend?.currency === available?.currency)?.spend,
    complete: statistics.data?.backfill_complete !== false,
  };
}

function runwayParts(
  { available, spend, complete }: ReturnType<typeof useSpendHistory>,
  format: ReturnType<typeof useFormat>,
  t: TFunction,
) {
  const found =
    available && spend && complete
      ? runway(BigInt(available.amount), BigInt(spend.amount ?? "0"), new Date())
      : undefined;
  if (!found || !spend)
    return {
      values: { noRunway: true },
      bar: { runFill: "", runMark0: "", runMark1: "" },
      labels: {} as Record<string, string>,
    };
  const [first, second] = found.marks;
  const mark = (at?: number) => (at === undefined ? "display: none" : `left: ${at * 100}%`);
  const average = format.average({
    amount: String(BigInt(spend.amount ?? "0") / BigInt(historyDays)),
    currency: spend.currency ?? "",
  });
  return {
    values: { noRunway: false },
    // the bar's styles are the board's own attributes, so they travel as text (manifest/shell.ts)
    bar: { runFill: `width: ${found.fill * 100}%`, runMark0: mark(first?.at), runMark1: mark(second?.at) },
    labels: {
      md1f3e891d3: t("shell.runway", { average }),
      m3bb8a15d6e: format.day(found.out),
      m47912ebb84: first ? format.monthName(first.month) : "",
      m57844391cf: second ? format.monthName(second.month) : "",
    },
  };
}

// The palette's pages: the shell's entries by the name the sidebar gives them, and the pages that stand under one.
const named = {
  ov: { label: "nav.overview", icon: "overview" },
  usage: { label: "nav.usage", icon: "usage" },
  logs: { label: "nav.calls", icon: "logs" },
  keys: { label: "nav.keys", icon: "keys" },
  mkeys: { label: "nav.managementKeys", icon: "mkey" },
  presets: { label: "nav.requestPresets", icon: "presets" },
  route: { label: "nav.routingPresets", icon: "route" },
  plugins: { label: "nav.plugins", icon: "plugin" },
  byok: { label: "nav.providerKeys", icon: "byok" },
  observe: { label: "nav.observe", icon: "cloud" },
  bill: { label: "nav.balance", icon: "wallet" },
  profile: { label: "nav.settings", icon: "settings" },
  security: { label: "nav.security", icon: "security" },
  notify: { label: "nav.notifications", icon: "bell" },
  prefs: { label: "nav.preferences", icon: "appearance" },
  models: { label: "nav.models", icon: "models" },
} as const satisfies Record<Page, { label: string; icon: GlyphName }>;
const billingPages = [
  { to: "/redeem", label: "nav.redeem" },
  { to: "/orders", label: "nav.orders" },
  { to: "/statement", label: "nav.statement" },
] as const;

function usePalettePages(): PalettePage[] {
  const { t } = useTranslation();
  return [
    ...keys.map((key) => {
      const { to, permission }: { to: string; permission?: string } = pages[key];
      return { to, permission, label: t(named[key].label), icon: named[key].icon };
    }),
    ...billingPages.map((page) => ({
      ...page,
      label: t(page.label),
      icon: "wallet" as const,
      permission: pages.bill.permission,
    })),
  ];
}

// ConsoleShell is the AxApp board's shell with the session's data: the bar with the path, the balance, help and the
// account menu, the sidebar on wide windows and the tabs on phones. What fails to load is said in its place; the rest
// of the shell works without it.
const pendingLabel = (t: TFunction, label: string) => `${label} · ${t("shell.pending")}`;

// The space switch's words: the personal space, and the team space and its entry, drawn and named as not built (O1).
function spacesText(t: TFunction, user: string, balance: string) {
  return {
    spUser: user,
    spBalance: balance,
    teamName: t("shell.space.other"),
    teamNote: t("shell.space.otherNote"),
    teamBalance: t("shell.pending"),
    newTeam: pendingLabel(t, t("shell.space.newTeam")),
    keyHint: searchKeys(),
  };
}

// What the board names differently here: the console's names, the computed runway, and the entries drawn but not built,
// which say so.
function boardDictionary(t: TFunction, runwayLabels: Record<string, string>) {
  const labels: Record<string, string> = {
    mf1de1e2621: t("nav.requestPresets"),
    mb9670c85a4: t("nav.routingPresets"),
    ...runwayLabels,
  };
  return <K extends string>(board: Record<K, string>) =>
    (key: K) =>
      labels[key] ?? (unbuilt.includes(key) ? pendingLabel(t, board[key]) : board[key]);
}

// The words and the one press the shell takes from the console rather than the board: the home link's name, the
// labels of the frame's landmarks, signing out, and the help entry that is drawn but not built.
function shellWords(t: TFunction, name: string | undefined, signOut: () => void) {
  return {
    reportUnbuilt: true,
    home: name ?? t("brand", { ns: "common" }),
    path: t("shell.path"),
    navigation: t("shell.navigation", { ns: "common" }),
    fnOut: signOut,
  };
}

// What the page puts into the bar, beside the site's mark: the help menu's addresses, the mark's way to the website, the
// account menu it shares with the website (the topbar board), the inbox's bell, and the website's 模型 ▾, 排行榜 ▾ and
// 文档 before the balance (at the end of 更多 on a phone), whose menus are the website's own and leave the console. The
// models' count is asked for once the pointer or the focus comes to them. The theme follows the system's turn with the
// tide (preferences.ts).
function useBarParts(popover: ReturnType<typeof usePopover>, signOut: () => void, mark: ReactNode) {
  const site = useQuery(siteQuery);
  const origin = window.location.origin;
  const help = helpLinkValues(site.data, origin);
  const menu = useAccountMenu(popover.meOpen, popover.closeMe, signOut, help.to_contact || undefined);
  useEffect(followSystem, []);
  const [near, setNear] = useState(false);
  const models = useQuery({ ...modelsQuery({}), enabled: near });
  const counts = { models: models.data?.data.length };
  const wake = () => setNear(true);
  const bell = <InboxBell open={popover.inboxOpen} onToggle={popover.oInbox} />;
  const siteNav = <NavFold place={{}} counts={counts} docsHref={help.to_docs} onNear={wake} />;
  return {
    values: { ...help, to_site: `${origin}/` },
    parts: { mark, menu },
    bell,
    quick: (
      <>
        {bell}
        <NavMenus place={{}} counts={counts} docsHref={help.to_docs} size="console" onNear={wake} />
      </>
    ),
    siteNav,
  };
}

function ConsoleShell({
  name,
  logoUrl,
  signOut,
  children,
}: {
  name?: string;
  logoUrl?: string;
  signOut: () => void;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const { page, slot } = useKeptPage(children);
  // drawn, the console is whole: a page left for it (signing in, the website) cross-fades into it now (crossing.ts)
  useEffect(() => arrivedWhole(), []);
  const phone = useBoardMedia(phoneWidth);
  const { level, ...pageValues } = usePageValues();
  const { dark, locale } = usePreferences();
  const balance = useBalanceText();
  const popover = usePopover();
  const bar = useBarParts(popover, signOut, <BoardMark name={name} logoUrl={logoUrl} />);
  const runway = useRunway(popover.balanceOpen);
  const [searching, setSearching] = useState(false);
  const current = usePage();
  const sections = usePaletteSections(usePalettePages(), current && pages[current].to, signOut, searching);
  const values = {
    ...frame,
    ...pageValues,
    ...popover,
    ...runway.values,
    ...useSidebarValues(),
    ...bar.values,
    ...shellWords(t, name, signOut),
    oK: () => setSearching(true),
    rootRef: watchSidebar,
    rootC: `${level} ${drawn}${dark ? " thD" : ""}`,
  };
  const english = i18n.language === "en";
  const dictionary = boardDictionary(t, runway.labels);
  const spaces = spacesText(t, pageValues.meN, balance.balance);
  // The page comes after the board, so the slot holds the page's element before the page's own effects run.
  return (
    <>
      {phone ? (
        <Phone
          t={dictionary(english ? phoneEn : phoneZh)}
          values={values}
          text={{ lang: locale, frameStyle }}
          link={RouterLink}
          {...bar.parts}
          bell={bar.bell}
          siteNav={bar.siteNav}
        >
          {slot}
        </Phone>
      ) : (
        <Wide
          t={dictionary(english ? wideEn : wideZh)}
          values={values}
          text={{ lang: locale, frameStyle, ...balance, ...spaces, ...runway.bar }}
          link={RouterLink}
          {...bar.parts}
          quick={bar.quick}
        >
          {slot}
        </Wide>
      )}
      {page}
      <CommandPalette open={searching} onOpenChange={setSearching} sections={sections} text={paletteText(t)} />
      <LanguageToast />
    </>
  );
}
