import {
  AccountMenu,
  Globe,
  type Language,
  LanguageList,
  LanguageToast,
  Logo,
  type MenuState,
  menuStep,
  Popover,
  SeaIcon,
  strokeFor24,
  switchLanguage,
  switchTheme,
  systemScheme,
  toggledTheme,
  usePreferences,
} from "@axiom/ui";
import { type MouseEvent, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { links } from "./links";
import type { Visitor } from "./public-session";
import s from "./topbar.module.css";

// The page a link stands for, so the bar marks the one shown.
export type PublicPage = "models" | "docs" | "other";

// Topbar is the bar of the website's pages other than the home page (topbar board): the mark, the pages in the middle,
// and on the right, for a guest, the language and the theme and the ways in; for a member, the console and the avatar,
// whose menu holds the language and the theme. The console's bar keeps the mark and the avatar in the same places, so
// going between them changes the bar in place (css/base.css).
export function Topbar({
  page,
  visitor,
  name,
  logoUrl,
  join,
  ask,
  onSignIn,
}: {
  page: PublicPage;
  visitor: Visitor;
  name: string;
  logoUrl?: string;
  join: boolean;
  ask?: string;
  onSignIn: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { t } = useTranslation();
  const nav = [
    { id: "models", href: links.models, label: t("topbar.models"), current: page === "models" },
    { id: "pricing", href: links.pricing, label: t("topbar.pricing"), current: false },
    { id: "docs", href: links.docs, label: t("topbar.docs"), current: page === "docs" },
  ];
  return (
    <header className={s.bar}>
      <a href={links.home} className={s.brand} aria-label={t("home", { site: name })}>
        <Logo name={name} logoUrl={logoUrl} />
      </a>
      <nav aria-label={t("navigation")} className={s.middle}>
        {nav.map((link) => (
          <a key={link.id} href={link.href} className={s.page} aria-current={link.current ? "page" : undefined}>
            {link.label}
          </a>
        ))}
      </nav>
      <div className={s.right} data-pending={visitor.status === "pending" || undefined}>
        {visitor.status === "member" ? (
          <>
            <a href="/console/" className={s.primary}>
              {t("topbar.console")}
            </a>
            <Avatar visitor={visitor} ask={ask} />
            <LanguageToast />
          </>
        ) : (
          <>
            <LanguageButton ask={ask} />
            <ThemeButton />
            <a href={links.signIn} className={join ? s.quiet : s.primary} onClick={onSignIn}>
              {t("signIn")}
            </a>
            {join ? (
              <a href={links.signUp} className={s.primaryWide}>
                {t("topbar.signUp")}
              </a>
            ) : null}
          </>
        )}
        <PhoneMenu nav={nav} join={join && visitor.status !== "member"} />
      </div>
    </header>
  );
}

function Avatar({ visitor, ask }: { visitor: Extract<Visitor, { status: "member" }>; ask?: string }) {
  const { t } = useTranslation("common");
  const { dark } = usePreferences();
  const email = visitor.session.user.email;
  const initial = email.slice(0, 1).toUpperCase();
  return (
    <Popover
      label={t("account.menu")}
      align="end"
      trigger={(props) => (
        <button type="button" className={s.avatar} aria-label={t("account.menu")} {...props}>
          <span>{initial}</span>
        </button>
      )}
    >
      {(close) => (
        <AccountMenu
          open
          user={{ initial, name: email.split("@")[0] ?? email, email }}
          console="/console/"
          ask={ask}
          dark={dark}
          onClose={close}
          onSignOut={() => {
            close();
            visitor.signOut();
          }}
        />
      )}
    </Popover>
  );
}

// The language before signing in: the globe and the language's name (only the globe on a phone), opening the language
// panel under it.
function LanguageButton({ ask }: { ask?: string }) {
  const { t, i18n } = useTranslation("common");
  const own = useTranslation().t("language");
  const language = i18n.language as Language;
  return (
    <Popover
      label={t("preferences.language")}
      align="end"
      trigger={(props) => (
        <button
          type="button"
          className={s.globe}
          aria-label={t("preferences.chooseLanguage", { name: own })}
          {...props}
        >
          <Globe />
          <span className={s.globeName} data-rewrite="roll">
            {own}
          </span>
        </button>
      )}
    >
      {(close) => <LanguagePanel ask={ask} language={language} close={close} />}
    </Popover>
  );
}

function LanguagePanel({ ask, language, close }: { ask?: string; language: Language; close: () => void }) {
  const [state, step] = useReducer(menuStep, { view: "languages", query: "", at: 0 } as MenuState);
  return (
    <div className={s.panel}>
      <LanguageList
        query={state?.query ?? ""}
        at={state?.at ?? 0}
        ask={ask}
        onQuery={(query) => step({ type: "query", query })}
        onMove={(by, count) => step({ type: "move", by, count })}
        onEscape={close}
        onPick={(picked) => {
          close();
          switchLanguage(picked, language);
        }}
      />
    </div>
  );
}

// The theme before signing in: the sea icon shows the look the page is in, and a press turns it to the other one. A
// press that lands on the system's own look follows the system again, and says so under the icon.
function ThemeButton() {
  const { t } = useTranslation("common");
  const { dark } = usePreferences();
  const [hint, setHint] = useState(false);
  // the hint keeps its words once it has said them, so it fades out whole rather than as an empty box
  const [said, setSaid] = useState(false);
  const timer = useRef(0);
  return (
    <span className={s.wrap}>
      <button
        type="button"
        className={s.icon}
        aria-label={dark ? t("preferences.toLight") : t("preferences.toDark")}
        title={dark ? t("preferences.toLight") : t("preferences.toDark")}
        onClick={() => {
          const next = toggledTheme(dark ? "dark" : "light", systemScheme());
          switchTheme(next);
          window.clearTimeout(timer.current);
          setHint(next === "system");
          if (next !== "system") return;
          setSaid(true);
          timer.current = window.setTimeout(() => setHint(false), 1800);
        }}
      >
        <SeaIcon dark={dark} />
      </button>
      <span className={s.hint} role="status" data-on={hint || undefined}>
        {said ? t("preferences.followingSystem") : ""}
      </span>
    </span>
  );
}

// On a phone the pages move from the middle of the bar into a menu at its end, with the way to register.
function PhoneMenu({ nav, join }: { nav: { id: string; href: string; label: string }[]; join: boolean }) {
  const { t } = useTranslation();
  return (
    <span className={s.phoneOnly}>
      <Popover
        label={t("topbar.menu")}
        role="menu"
        align="end"
        trigger={(props) => (
          <button type="button" className={s.icon} aria-label={t("topbar.menu")} {...props}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeFor24(20)}
              aria-hidden="true"
            >
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            </svg>
          </button>
        )}
      >
        {() => (
          <div className={s.menu}>
            {nav.map((link) => (
              <a key={link.id} role="menuitem" href={link.href} className={s.menuItem}>
                {link.label}
              </a>
            ))}
            {join ? (
              <>
                <i className={s.rule} />
                <a role="menuitem" href={links.signUp} className={s.menuItem}>
                  {t("topbar.signUp")}
                </a>
              </>
            ) : null}
          </div>
        )}
      </Popover>
    </span>
  );
}
