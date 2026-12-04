import {
  AccountMenu,
  type Ask,
  boardMedia,
  LanguageToast,
  Logo,
  NavMenus,
  navPath,
  navPlace,
  Popover,
  searchKeys,
  shared,
  useBoardMedia,
  usePreferences,
} from "@axiom/ui";
import { type MouseEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { links } from "./links";
import { PhoneMenu } from "./phone-menu";
import { LanguageButton, ThemeButton } from "./prefs-buttons";
import type { Visitor } from "./public-session";
import { SearchIcon, usePublicModelList, useSiteSearch } from "./site-search";
import s from "./topbar.module.css";

// the width from which the bar shows the language button (.wideOnly)
const wideBar = boardMedia("(width >= 640px)");

// Topbar is the bar of the website's pages other than the home page (topbar design 「公共顶栏」): the mark on the left,
// and on the right the search, 模型 ▾, 排行榜 ▾ and 文档, a rule, then for a guest the language, the theme and the
// ways in, for a member the console and the avatar, whose menu holds the language and the theme. Below 1100px the
// search box is an icon; on a phone the pages move into a menu sheet. The console's bar keeps the mark and the avatar
// in the same places, so going between them changes the bar in place (css/base.css).
export function Topbar({
  visitor,
  name,
  logoUrl,
  join,
  ask,
  onSignIn,
}: {
  visitor: Visitor;
  name: string;
  logoUrl?: string;
  join: boolean;
  ask?: Ask;
  onSignIn: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { t } = useTranslation();
  const place = navPlace(window.location.pathname);
  const search = useSiteSearch();
  // the models' count is asked for once the visitor comes near the bar (or presses it, on a phone), so it is there when
  // a menu opens
  const [near, setNear] = useState(false);
  const wake = () => setNear(true);
  const models = usePublicModelList(near || search.open);
  const counts = { models: models?.length };
  const member = visitor.status === "member";
  // the language button is on the bar from 640px (.wideOnly); narrower, it is in the menu and the bubble is not mounted
  const wide = useBoardMedia(wideBar);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the bar only notes that the visitor came near; its controls answer
    <header className={s.bar} onPointerEnter={wake} onFocus={wake} onClickCapture={wake}>
      <a href={links.home} className={s.brand} aria-label={t("home", { site: name })}>
        <Logo name={name} logoUrl={logoUrl} />
      </a>
      <div className={s.right}>
        <button type="button" className={s.search} aria-haspopup="dialog" onClick={search.toggle}>
          <SearchIcon />
          <span className={s.searchText}>{t("search.label")}</span>
          <kbd className={shared.kbd}>{searchKeys()}</kbd>
        </button>
        <button
          type="button"
          className={s.searchIcon}
          aria-haspopup="dialog"
          aria-label={t("search.label")}
          onClick={search.toggle}
        >
          <SearchIcon size={20} />
        </button>
        <span className={s.wideOnly}>
          <NavMenus place={place} counts={counts} docsHref={navPath.docs} />
          <i className={s.divider} aria-hidden="true" />
        </span>
        <span className={s.who} data-pending={visitor.status === "pending" || undefined}>
          {member ? (
            <>
              <a href="/console/" className={s.primary}>
                {t("topbar.console")}
              </a>
              <Avatar visitor={visitor} ask={ask} />
              <LanguageToast />
            </>
          ) : (
            <Guest
              join={join}
              ask={ask}
              bubble={visitor.status === "guest" && visitor.confirmed && wide}
              onSignIn={onSignIn}
            />
          )}
        </span>
        <PhoneMenu place={place} counts={counts} member={member} ask={ask} onSignIn={onSignIn} />
      </div>
      {search.element}
    </header>
  );
}

// A guest's end of the bar: the language and the theme, signing in as a text button and registering as the main one;
// a site that takes nobody new makes signing in the main one. A phone keeps only the main way in. bubble is whether the
// browser's language may be offered under the language button: a guest the server confirmed, on a bar that shows it.
function Guest({
  join,
  ask,
  bubble,
  onSignIn,
}: {
  join: boolean;
  ask?: Ask;
  bubble: boolean;
  onSignIn: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <span className={s.wideOnly}>
        <LanguageButton ask={ask} bubble={bubble} />
        <ThemeButton />
        {join ? (
          <a href={links.signIn} className={s.quiet} onClick={onSignIn}>
            {t("signIn")}
          </a>
        ) : null}
      </span>
      {join ? (
        <a href={links.signUp} className={s.primary}>
          {t("topbar.signUp")}
        </a>
      ) : (
        <a href={links.signIn} className={s.primary} onClick={onSignIn}>
          {t("signIn")}
        </a>
      )}
    </>
  );
}

function Avatar({ visitor, ask }: { visitor: Extract<Visitor, { status: "member" }>; ask?: Ask }) {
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
