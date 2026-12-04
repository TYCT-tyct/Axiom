import {
  type Ask,
  Globe,
  type Language,
  LanguageList,
  type MenuState,
  menuStep,
  Popover,
  SeaIcon,
  switchLanguage,
  switchTheme,
  systemScheme,
  toggledTheme,
  usePreferences,
} from "@axiom/ui";
import { useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import s from "./prefs-buttons.module.css";

// The language before signing in: the globe and the language's name, opening the language panel under it.
export function LanguageButton({ ask }: { ask?: Ask }) {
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
          <span data-rewrite="roll">{own}</span>
        </button>
      )}
    >
      {(close) => <LanguagePanel ask={ask} language={language} close={close} />}
    </Popover>
  );
}

export function LanguagePanel({ ask, language, close }: { ask?: Ask; language: Language; close: () => void }) {
  const [state, step] = useReducer(menuStep, { view: "languages", query: "", at: 0 } as MenuState);
  return (
    <div className={s.panel}>
      <LanguageList
        query={state?.query ?? ""}
        at={state?.at ?? 0}
        ask={
          typeof ask === "function"
            ? () => {
                close();
                ask();
              }
            : ask
        }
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
export function ThemeButton({ up = false }: { up?: boolean }) {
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
      <span className={s.hint} role="status" data-on={hint || undefined} data-up={up || undefined}>
        {said ? t("preferences.followingSystem") : ""}
      </span>
    </span>
  );
}
