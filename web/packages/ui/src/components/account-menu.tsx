import {
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { type MenuEvent, type MenuState, menuStep } from "../account-menu-state";
import { type Language, languageNames } from "../i18n";
import { switchLanguage } from "../language";
import { motion } from "../motion";
import { currentTheme, subscribeTheme, switchTheme, type Theme, themes } from "../preferences";
import s from "./account-menu.module.css";
import { Glyph, type GlyphName } from "./glyph";
import { Icon } from "./icon";
import { type Ask, LanguageList } from "./language-list";
import { Globe, LookIcon, SeaIcon } from "./pref-icons";
import { shared } from "./shared";

type Entry = { href: string; label: string; icon: GlyphName; current?: boolean };
type LinkProps = { href: string; className?: string; "aria-current"?: "page"; children: ReactNode };

type Props = {
  open: boolean;
  user: { initial: string; name: string; email: string };
  entries?: Entry[];
  link?: ComponentType<LinkProps>;
  console?: string;
  ask?: Ask;
  dark: boolean;
  onClose: () => void;
  onSignOut: () => void;
};

// AccountMenu is the avatar's menu, the same on the website's pages and in the console (topbar board): who is signed
// in, the account's pages where the app has them, the language (a row that turns the menu into the language list in
// place, with a way back), the appearance as three segments, the way into the console on the website, and signing out.
// open resets it to its main list each time the menu opens. link renders an entry's address (the console's router).
export function AccountMenu(props: Props) {
  const { open, ask, onClose } = props;
  const { i18n } = useTranslation("common");
  const [state, step] = useReducer(menuStep, null as MenuState);
  useEffect(() => step({ type: open ? "open" : "close" }), [open]);
  const root = useRef<HTMLDivElement>(null);
  const languageRow = useRef<HTMLButtonElement>(null);
  const view = state?.view;
  const was = useRef(view);
  // coming back from the language list, focus returns to the row that opened it
  useEffect(() => {
    if (was.current === "languages" && view === "main") languageRow.current?.focus({ preventScroll: true });
    was.current = view;
  }, [view]);
  const language = i18n.language as Language;
  // The menu changes its content in place: focus is held on the menu itself meanwhile, so the control that is taken away
  // does not leave focus outside the menu (which would close it).
  const turn = (type: "languages" | "back") => {
    root.current?.focus({ preventScroll: true });
    step({ type });
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || view !== "languages") return;
    event.preventDefault();
    event.stopPropagation();
    turn("back");
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape in the language list steps back to the main list rather than closing.
    <div ref={root} tabIndex={-1} className={s.root} onKeyDown={keys}>
      {state?.view === "languages" ? (
        <Languages
          state={state}
          ask={
            typeof ask === "function"
              ? () => {
                  onClose();
                  ask();
                }
              : ask
          }
          onStep={step}
          onBack={() => turn("back")}
          onPick={(picked) => {
            step({ type: "picked" });
            onClose();
            switchLanguage(picked, language);
          }}
        />
      ) : (
        <MainList {...props} language={language} languageRow={languageRow} onLanguages={() => turn("languages")} />
      )}
    </div>
  );
}

function Languages({
  state,
  ask,
  onStep,
  onBack,
  onPick,
}: {
  state: NonNullable<MenuState>;
  ask?: Ask;
  onStep: (event: MenuEvent) => void;
  onBack: () => void;
  onPick: (language: Language) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <>
      <div className={s.head}>
        <button type="button" className={s.back} aria-label={t("preferences.back")} onClick={onBack}>
          <Icon name="left" />
        </button>
        <span>{t("preferences.language")}</span>
      </div>
      <LanguageList
        query={state.query}
        at={state.at}
        ask={ask}
        onQuery={(query) => onStep({ type: "query", query })}
        onMove={(by, count) => onStep({ type: "move", by, count })}
        onEscape={onBack}
        onPick={onPick}
      />
    </>
  );
}

function MainList({
  user,
  entries = [],
  link: Link = PlainLink,
  console: consoleHref,
  dark,
  onSignOut,
  language,
  languageRow,
  onLanguages,
}: Props & { language: Language; languageRow: RefObject<HTMLButtonElement | null>; onLanguages: () => void }) {
  const { t } = useTranslation("common");
  return (
    <>
      <div className={s.who}>
        <span className={s.avatar}>{user.initial}</span>
        <span className={s.whoText}>
          <b>{user.name}</b>
          <span className={shared.sub}>{user.email}</span>
        </span>
      </div>
      <i className={s.rule} />
      {entries.map((entry) => (
        <Link key={entry.href} href={entry.href} className={s.row} aria-current={entry.current ? "page" : undefined}>
          <Glyph name={entry.icon} selected={entry.current} />
          <span>{entry.label}</span>
        </Link>
      ))}
      <button ref={languageRow} type="button" className={s.row} onClick={onLanguages}>
        <Globe />
        <span>{t("preferences.language")}</span>
        <em lang={language === "zh" ? "zh-CN" : "en"} data-rewrite="roll">
          {languageNames[language]}
        </em>
        <Icon name="right" />
      </button>
      <div className={s.heading}>
        <SeaIcon dark={dark} size={16} />
        <span>{t("preferences.theme")}</span>
      </div>
      <LookSwitch />
      <i className={s.rule} />
      {consoleHref ? (
        <a className={s.row} href={consoleHref}>
          <span>{t("account.console")}</span>
        </a>
      ) : null}
      <button type="button" className={s.row} data-muted="" onClick={onSignOut}>
        <span>{t("account.signOut")}</span>
      </button>
    </>
  );
}

function PlainLink({ children, ...props }: LinkProps) {
  return <a {...props}>{children}</a>;
}

// LookSwitch is the appearance as three segments; the chosen one's ground slides over, stretching a little on the way
// and settling back, like a drop of water (topbar board .tbpill).
function LookSwitch() {
  const { t } = useTranslation("common");
  const theme = useSyncExternalStore(subscribeTheme, currentTheme);
  const pill = useRef<HTMLElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const was = useRef<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const on = group.current?.querySelector<HTMLElement>(`[data-theme-choice="${theme}"]`);
    const ground = pill.current;
    if (!on || !ground) return;
    const to = { left: on.offsetLeft, width: on.offsetWidth };
    ground.style.left = `${to.left}px`;
    ground.style.width = `${to.width}px`;
    const from = was.current;
    was.current = to;
    if (!from || Math.abs(from.left - to.left) < 1) return;
    const a = Math.min(from.left, to.left);
    const b = Math.max(from.left + from.width, to.left + to.width);
    ground.animate(
      [
        { left: `${from.left}px`, width: `${from.width}px` },
        { left: `${to.left > from.left ? from.left + 4 : a}px`, width: `${b - a - 4}px`, offset: 0.45 },
        { left: `${to.left}px`, width: `${to.width}px` },
      ],
      { duration: motion.ms.base, easing: motion.ease.tide },
    );
  }, [theme]);
  return (
    <div ref={group} className={s.looks} role="radiogroup" aria-label={t("preferences.theme")}>
      <i ref={pill} className={s.pill} aria-hidden="true" />
      {themes.map((value: Theme) => (
        // biome-ignore lint/a11y/useSemanticElements: three buttons in a radio group, as the board draws them.
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={value === theme}
          data-theme-choice={value}
          className={s.look}
          onClick={() => switchTheme(value)}
        >
          <LookIcon look={value} />
          <span>{t(`preferences.themes.${value}`)}</span>
        </button>
      ))}
    </div>
  );
}
