import { type ComponentType, Fragment, type ReactNode, useState, useSyncExternalStore } from "react";
import { adminBoard as a, board } from "../board-classes";
import { classes } from "../classes";
import type { Theme } from "../preferences";
import s from "./admin-shell.module.css";
import { Crumbs, PhoneTitle } from "./admin-shell-place";
import { Avatar } from "./avatar";
import { BoardMark, usePreferences } from "./board-shell";
import { Dialog, SidePanel } from "./dialog";
import { Glyph, type GlyphName } from "./glyph";
import { NavGroup } from "./nav-group";
import { Popover } from "./popover";
import { Segmented } from "./segmented";
import { useSelectionBlock } from "./selection-block";
import { type Shortcut, ShortcutList } from "./shortcut-list";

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

const subscribeMedia = (query: string) => (changed: () => void) => {
  const list = matchMedia(query);
  list.addEventListener("change", changed);
  return () => list.removeEventListener("change", changed);
};

function useMedia(query: string) {
  return useSyncExternalStore(subscribeMedia(query), () => matchMedia(query).matches);
}

// The board's three widths (adMode in admin_core.js): a phone under 600px, a tablet under 1100px whose sidebar folds to
// an icon rail, and a desktop. The rail stays as the person last set it, at either width.
function useLayout() {
  const phone = useMedia("(max-width: 599px)");
  const wide = useMedia("(min-width: 1100px)");
  const [folded, setFolded] = useState<boolean>();
  const rail = folded ?? !wide;
  return { phone, wide, rail, toggle: () => setFolded(!rail) };
}

// The palette's keys as this computer names them, for the search button and the keyboard help.
export const searchKeys = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K");

// AdminShell is the admin board's frame (adShell in admin_core.js): the top bar with search, the bell, help and the
// account; the sidebar in four named groups, which folds to an icon rail and gives way to the settings' own navigation;
// and on a phone the bottom entries with 更多. The document scrolls (docs/frontend.md「外壳与滚动」); the sidebar is
// sticky under the bar and scrolls itself. The page sits inside the board's root (.board.ax.ov) for the board-styled
// parts it is built from.
export function AdminShell(props: AdminShellProps) {
  const { phone, wide, rail, toggle } = useLayout();
  const settingsOpen = Boolean(props.settings?.groups.some((group) => group.entries.some((entry) => entry.current)));
  return (
    <div className={classes(board.board, board.ax, board.ov)} data-admin="">
      <div className={classes(board.fr, s.frame)}>
        <div
          className={classes(a.app, s.root, !phone && rail && a.cold, settingsOpen && a.adset)}
          data-shell="app"
          data-rail={!phone && rail ? "" : undefined}
        >
          <TopBar {...props} phone={phone} wide={wide} />
          <div className={a.abody} data-shell="body">
            {phone ? null : <Sidebar {...props} rail={rail} settingsOpen={settingsOpen} onToggle={toggle} />}
            <div className={classes(a.mainw2, s.panel)}>
              <main id="main" tabIndex={-1} className={classes(a.scroll, s.main)}>
                <div className={a.pin}>{props.children}</div>
              </main>
            </div>
          </div>
          {phone ? <PhoneTabs {...props} /> : null}
        </div>
      </div>
    </div>
  );
}

function TopBar(props: AdminShellProps & { phone: boolean; wide: boolean }) {
  const { link: Link, text } = props;
  const keys = searchKeys();
  return (
    <header className={classes(a.bar, !props.phone && a.g11, s.bar)}>
      <div className={a.g11l}>
        <Link href={props.homeHref} className={a.glogo} aria-label={text.home}>
          <span className={a.bm}>
            <BoardMark name={props.brand.name} logoUrl={props.brand.logoUrl} />
          </span>
        </Link>
        {props.phone ? <PhoneTitle {...props} /> : <Crumbs {...props} />}
      </div>
      {props.phone ? null : (
        <button type="button" className={a.search} onClick={props.onSearch} aria-keyshortcuts="Meta+K Control+K">
          <Glyph name="search" />
          <span className={a.kph}>{props.wide ? text.searchHint : text.search}</span>
          <kbd className={board.mono}>{keys}</kbd>
        </button>
      )}
      <div className={a.g11r}>
        {props.phone ? (
          <button type="button" className={a.phoneSearch} aria-label={text.search} onClick={props.onSearch}>
            <Glyph name="search" size={20} />
          </button>
        ) : null}
        {props.alerts ? <Bell {...props} alerts={props.alerts} /> : null}
        <Help text={text} shortcuts={props.shortcuts} version={props.version} onReport={props.onReport} />
        <Account {...props} />
      </div>
    </header>
  );
}

function Bell({ alerts, link: Link, text }: AdminShellProps & { alerts: NonNullable<AdminShellProps["alerts"]> }) {
  const label = alerts.count ? text.alertsWithCount(alerts.count) : text.alerts;
  return (
    <Popover
      label={text.unresolved}
      align="end"
      trigger={(trigger) => (
        <button type="button" {...trigger} className={classes(a.bell, alerts.count > 0 && a.has)} aria-label={label}>
          <Glyph name="bell" />
          {alerts.count > 0 && <em aria-hidden="true" />}
        </button>
      )}
    >
      {(close) => (
        <div className={s.menu} data-wide="">
          <span className={board.pmh}>{text.unresolved}</span>
          {alerts.items.length ? (
            alerts.items.map((alert) => (
              <Link key={alert.key} href={alert.href} className={a.alert} onClick={close}>
                <span className={classes(a.qsd, alert.severe ? board.fail : board.warn)} aria-hidden="true">
                  <i />
                </span>
                <span className={a.adbit}>
                  <b>{alert.title}</b>
                  <span>{alert.detail}</span>
                </span>
              </Link>
            ))
          ) : (
            <p className={a.adbn}>{text.noAlerts}</p>
          )}
          <i className={board.pmd} />
          <Link href={alerts.allHref} className={board.pmi} onClick={close}>
            <Glyph name="bell" />
            {text.allAlerts}
          </Link>
          {alerts.rulesHref ? (
            <Link href={alerts.rulesHref} className={board.pmi} onClick={close}>
              <Glyph name="settings" />
              {text.alertRules}
            </Link>
          ) : null}
        </div>
      )}
    </Popover>
  );
}

// Help: reporting a problem, the keyboard shortcuts in a dialog of their own (adA_keys), and the version running.
function Help({
  text,
  shortcuts,
  version,
  onReport,
}: {
  text: AdminShellText;
  shortcuts: readonly Shortcut[];
  version?: string;
  onReport?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Popover
        label={text.help}
        align="end"
        trigger={(trigger) => (
          <button type="button" {...trigger} className={a.help} aria-label={text.help}>
            <Glyph name="help" size={20} />
          </button>
        )}
      >
        {(close) => (
          <div className={s.menu}>
            {onReport ? (
              <button
                type="button"
                className={board.pmi}
                onClick={() => {
                  close();
                  onReport();
                }}
              >
                <Glyph name="report" />
                {text.reportProblem}
              </button>
            ) : null}
            <button
              type="button"
              className={board.pmi}
              onClick={() => {
                close();
                setOpen(true);
              }}
            >
              <Glyph name="search" />
              {text.shortcuts}
            </button>
            {version ? (
              <>
                <i className={board.pmd} />
                <span className={classes(board.pmi, s.static)}>
                  <Glyph name="status" />
                  {text.version(version)}
                </span>
              </>
            ) : null}
          </div>
        )}
      </Popover>
      {open ? (
        <Dialog title={text.shortcuts} onClose={() => setOpen(false)}>
          <ShortcutList items={shortcuts} />
        </Dialog>
      ) : null}
    </>
  );
}

// Who is signed in, at the head of the account menu.
function Who({ account }: { account: AdminShellProps["account"] }) {
  return (
    <div className={a.mhd}>
      <Avatar name={account.name} size="lg" />
      <span className={a.pmt}>
        <b>{account.name}</b>
        <span>{account.email}</span>
      </span>
    </div>
  );
}

function Account({ account, text, onSignOut, link: Link }: AdminShellProps) {
  const preferences = usePreferences();
  return (
    <Popover
      label={text.account}
      align="end"
      trigger={(trigger) => (
        <button type="button" {...trigger} className={a.avatar} aria-label={text.account}>
          <Avatar name={account.name} />
        </button>
      )}
    >
      {(close) => (
        <div className={s.menu} data-wide="">
          <Who account={account} />
          <i className={board.pmd} />
          {account.href ? (
            <Link href={account.href} className={board.pmi} onClick={close}>
              <Glyph name="security" />
              {text.myLogin}
            </Link>
          ) : null}
          {account.consoleHref ? (
            <a href={account.consoleHref} className={board.pmi} target="_blank" rel="noopener" onClick={close}>
              <Glyph name="link" />
              {text.openConsole}
            </a>
          ) : null}
          <button
            type="button"
            className={board.pmi}
            lang={preferences.other.locale}
            onClick={preferences.other.choose}
          >
            <Glyph name="link" />
            {preferences.other.name}
          </button>
          <i className={board.pmd} />
          <span className={board.pmh}>{text.appearance}</span>
          <div className={s.themes}>
            <Segmented
              label={text.appearance}
              value={preferences.theme}
              options={preferences.themes.map((theme) => ({ value: theme, label: text.themes[theme] }))}
              onChange={preferences.chooseTheme}
            />
          </div>
          <i className={board.pmd} />
          <button
            type="button"
            className={a.signOut}
            onClick={() => {
              close();
              onSignOut();
            }}
          >
            {text.signOut}
          </button>
        </div>
      )}
    </Popover>
  );
}

function Entry({
  entry,
  link: Link,
  rail,
  text,
  tile = false,
  onClick,
}: {
  entry: ShellEntry;
  link: ShellLink;
  rail: boolean;
  text: AdminShellText;
  tile?: boolean;
  onClick?: () => void;
}) {
  const count = entry.count ? text.pending(entry.count) : undefined;
  return (
    <Link
      href={entry.href}
      className={classes(tile ? a.qmi : a.entry, entry.current && board.on)}
      aria-current={entry.current ? "page" : undefined}
      onClick={onClick}
    >
      <Glyph name={entry.icon} size={20} selected={entry.current} />
      <span className={a.nl}>
        {entry.label}
        {rail && count ? <span className={s.tipCount}>{count}</span> : null}
      </span>
      {count ? (
        <span className={tile ? a.tabCount : a.count} role="img" aria-label={count}>
          {entry.count}
        </span>
      ) : null}
    </Link>
  );
}

function Sidebar(props: AdminShellProps & { rail: boolean; settingsOpen: boolean; onToggle: () => void }) {
  const { settings, text, rail } = props;
  const main = !(props.settingsOpen && settings);
  // one block slides between the entries (POLISH.md「换页」); the settings' navigation is a nav of its own, so going in
  // or out of it puts the block in place
  const selection = useSelectionBlock('[aria-current="page"]');
  return (
    <aside className={classes(a.sidebar, s.sidebar)}>
      <div className={a.qsl}>
        <div className={classes(a.qpn, main ? a.adpn0 : a.adpn1)}>
          <nav
            key={main ? "main" : "settings"}
            ref={selection}
            className={classes(a.qnv, s.nav)}
            aria-label={main ? text.navigation : text.settingsNavigation}
          >
            {main ? <MainNav {...props} /> : <SettingsNav {...props} settings={settings} />}
          </nav>
        </div>
      </div>
      <div className={a.sbot}>
        <div className={a.sfl}>
          <button
            type="button"
            className={a.fold}
            aria-expanded={!rail}
            aria-label={rail ? text.expand : text.collapse}
            onClick={props.onToggle}
          >
            <Glyph name="collapse" />
            <span className={a.nl}>{rail ? text.expand : text.collapse}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}

function Groups({
  groups,
  tall,
  ...rest
}: {
  groups: readonly ShellGroup[];
  tall?: boolean;
  link: ShellLink;
  rail: boolean;
  text: AdminShellText;
}) {
  return groups.map((group) => (
    <NavGroup key={group.label} label={group.label} tall={tall}>
      {group.entries.map((entry) => (
        <Entry key={entry.href} entry={entry} {...rest} />
      ))}
    </NavGroup>
  ));
}

function MainNav({ groups, settings, link: Link, rail, text }: AdminShellProps & { rail: boolean }) {
  return (
    <>
      <Groups groups={groups} link={Link} rail={rail} text={text} />
      {settings ? (
        <div className={a.foot}>
          <Link href={settings.entry.href} className={a.entry}>
            <Glyph name={settings.entry.icon} size={20} selected={settings.entry.current} />
            <span className={a.nl}>{settings.entry.label}</span>
            <span className={a.adcv}>
              <Glyph name="chevron" />
            </span>
          </Link>
        </div>
      ) : null}
    </>
  );
}

function SettingsNav({
  settings,
  link: Link,
  rail,
  text,
}: AdminShellProps & { rail: boolean; settings: NonNullable<AdminShellProps["settings"]> }) {
  return (
    <>
      <div className={a.qnvg}>
        <Link href={settings.backHref} className={a.back}>
          <span className={a.backArrow}>
            <Glyph name="back" />
          </span>
          <span className={a.nl}>{text.back}</span>
        </Link>
      </div>
      <Groups groups={settings.groups} link={Link} rail={rail} text={text} tall />
    </>
  );
}

// The phone's bottom entries, then 更多, which lists every page in the same groups and the settings (adA_more).
function PhoneTabs(props: AdminShellProps) {
  const { tabs, link: Link, text } = props;
  const [more, setMore] = useState(false);
  const elsewhere = !tabs.some((tab) => tab.current);
  return (
    <>
      <nav className={classes(a.tabs, s.tabs)} data-shell="tabs" aria-label={text.navigation}>
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            className={tab.current ? board.on : undefined}
            aria-current={tab.current ? "page" : undefined}
          >
            <Glyph name={tab.icon} size={20} selected={tab.current} />
            <span>{tab.label}</span>
            {tab.count ? (
              <em className={a.tabCount} role="img" aria-label={text.pending(tab.count)}>
                {tab.count}
              </em>
            ) : null}
          </Link>
        ))}
        <button
          type="button"
          className={classes(s.more, elsewhere && board.on)}
          aria-expanded={more}
          data-on={elsewhere ? "" : undefined}
          onClick={() => setMore(true)}
        >
          <Glyph name="more" size={20} selected={elsewhere} />
          <span>{text.more}</span>
        </button>
      </nav>
      {more ? <MoreSheet {...props} onClose={() => setMore(false)} /> : null}
    </>
  );
}

function MoreSheet({ groups, settings, link, text, onClose }: AdminShellProps & { onClose: () => void }) {
  const all = settings
    ? [...groups, { label: settings.entry.label, entries: settings.groups.flatMap((group) => group.entries) }]
    : groups;
  return (
    <SidePanel drawer title={text.more} onClose={onClose}>
      {all.map((group) => (
        <Fragment key={group.label}>
          <span className={board.pmh}>{group.label}</span>
          <div className={a.qmg}>
            {group.entries.map((entry) => (
              <Entry key={entry.href} entry={entry} link={link} rail={false} text={text} tile onClick={onClose} />
            ))}
          </div>
        </Fragment>
      ))}
    </SidePanel>
  );
}
