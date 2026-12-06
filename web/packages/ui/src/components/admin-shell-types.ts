import type { ComponentType, ReactNode } from "react";
import type { Theme } from "../preferences";
import type { GlyphName } from "./glyph";
import type { Shortcut } from "./shortcut-list";

// One page of the navigation: where it is, what it is called, its icon, whether it is the page open now, and how many
// things on it wait for someone (shown only when the count is known and above zero).
export type ShellEntry = { href: string; label: string; icon: GlyphName; current: boolean; count?: number };
export type ShellGroup = { label: string; entries: readonly ShellEntry[] };
// An alert the bell lists; href opens it.
type ShellAlert = { key: string; title: string; detail: string; href: string; severe: boolean };

// The app's router link: the shell never imports a router, it renders whatever link the app gives it.
export type ShellLink = ComponentType<{
  href: string;
  className?: string;
  "aria-current"?: "page";
  "aria-label"?: string;
  onClick?: () => void;
  children: ReactNode;
}>;

export type AdminShellText = {
  navigation: string;
  settingsNavigation: string;
  home: string;
  // The breadcrumb's first step (管理后台), back to the first page, and its label for screen readers.
  root: string;
  location: string;
  search: string;
  searchHint: string;
  alerts: string;
  alertsWithCount: (count: number) => string;
  unresolved: string;
  noAlerts: string;
  allAlerts: string;
  alertRules: string;
  help: string;
  shortcuts: string;
  reportProblem: string;
  version: (version: string) => string;
  account: string;
  myLogin: string;
  openConsole: string;
  appearance: string;
  themes: Record<Theme, string>;
  signOut: string;
  back: string;
  more: string;
  collapse: string;
  expand: string;
  pending: (count: number) => string;
};

export type AdminShellProps = {
  brand: { name: string; logoUrl?: string };
  homeHref: string;
  groups: readonly ShellGroup[];
  // The system settings: the entry at the sidebar's foot, and the navigation that replaces the sidebar's while one of
  // its pages is open, with the way back to the page the person came from.
  settings?: { entry: ShellEntry; groups: readonly ShellGroup[]; backHref: string };
  // The phone's bottom entries before 更多.
  tabs: readonly ShellEntry[];
  // The bell; absent when the session may not see alerts.
  alerts?: { items: readonly ShellAlert[]; count: number; allHref: string; rulesHref?: string };
  // href is the page of the person's own sign-in (我的登录), first in the avatar's menu.
  // consoleHref is the user console, which is on another address (adA_toconsole); absent when it is not known.
  account: { name: string; email: string; href?: string; consoleHref?: string };
  shortcuts: readonly Shortcut[];
  // The version of the program this build ships in, last in the help menu; absent when the build is not stamped.
  version?: string;
  onSearch: () => void;
  // 报告问题 in the help menu (adA_report); the app draws the dialog.
  onReport?: () => void;
  onSignOut: () => void;
  link: ShellLink;
  text: AdminShellText;
  children: ReactNode;
};
