import {
  type Ask,
  Globe,
  type Language,
  LanguagePanel,
  type NavCounts,
  NavIcon,
  type NavPlace,
  NavRows,
  navPath,
  strokeFor24,
} from "@axiom/ui";
import { type MouseEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { links } from "./links";
import { Overlay } from "./overlay";
import s from "./phone-menu.module.css";
import { ThemeButton } from "./prefs-buttons";
import { CloseIcon } from "./site-search";

// PhoneMenu is the website's menu on a phone (topbar design 「手机菜单」): a sheet from the bottom titled 菜单 with a
// way to close it, the models group's four pages, the rankings group's three, a rule and the docs; a guest also finds
// the language, the theme and signing in on its last line. The language turns the sheet into the language list in
// place. Following a page closes the sheet first.
export function PhoneMenu({
  place,
  counts,
  member,
  ask,
  onSignIn,
}: {
  place: NavPlace;
  counts: NavCounts;
  member: boolean;
  ask?: Ask;
  onSignIn: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [languages, setLanguages] = useState(false);
  const close = () => {
    setOpen(false);
    setLanguages(false);
  };
  return (
    <span className={s.phoneOnly}>
      <button
        type="button"
        className={s.button}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("topbar.menu")}
        onClick={() => setOpen(true)}
      >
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
      <Overlay open={open} onClose={close} label={t("topbar.menu")} look="sheet">
        <div className={s.head}>
          <span>{t("topbar.menu")}</span>
          <button type="button" className={s.button} aria-label={t("search.close")} onClick={close}>
            <CloseIcon />
          </button>
        </div>
        {languages ? (
          <Languages ask={ask} onDone={() => setLanguages(false)} />
        ) : (
          <>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the links inside are followed; the sheet only closes */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: a link pressed by a key fires this click too */}
            <div className={s.body} onClick={(event) => (event.target as Element).closest("a") && close()}>
              {(["models", "rankings"] as const).map((group) => (
                <div key={group}>
                  <div className={s.group}>{t(`siteNav.${group}`, { ns: "common" })}</div>
                  <NavRows group={group} place={place} counts={counts} size="sheet" />
                </div>
              ))}
              <i className={s.rule} aria-hidden="true" />
              <a href={navPath.docs} className={s.docs} aria-current={place.group === "docs" ? "page" : undefined}>
                <NavIcon page="docs" size={20} />
                <span>{t("siteNav.docs", { ns: "common" })}</span>
              </a>
            </div>
            {member ? null : <GuestLine onLanguages={() => setLanguages(true)} onSignIn={onSignIn} />}
          </>
        )}
      </Overlay>
    </span>
  );
}

function GuestLine({
  onLanguages,
  onSignIn,
}: {
  onLanguages: () => void;
  onSignIn: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={s.foot}>
      <button type="button" className={s.language} onClick={onLanguages}>
        <Globe />
        <span>{t("language")}</span>
      </button>
      <ThemeButton up />
      <span className={s.gap} />
      <a href={links.signIn} className={s.signIn} onClick={onSignIn}>
        {t("signIn")}
      </a>
    </div>
  );
}

function Languages({ ask, onDone }: { ask?: Ask; onDone: () => void }) {
  const { i18n } = useTranslation();
  return <LanguagePanel ask={ask} language={i18n.language as Language} close={onDone} />;
}
