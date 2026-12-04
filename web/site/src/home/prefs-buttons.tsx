import {
  type Ask,
  Globe,
  type Language,
  LanguagePanel,
  Popover,
  SeaIcon,
  switchTheme,
  systemScheme,
  toggledTheme,
  usePreferences,
} from "@axiom/ui";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LanguageBubble } from "./language-bubble";
import s from "./prefs-buttons.module.css";

// The language before signing in: the globe and the language's name, opening the language panel under it. bubble is
// whether the browser's language may be offered under it: a confirmed guest, on a bar wide enough to show the button.
export function LanguageButton({ ask, bubble }: { ask?: Ask; bubble: boolean }) {
  const { t, i18n } = useTranslation("common");
  const own = useTranslation().t("language");
  const language = i18n.language as Language;
  return (
    <span className={s.wrap}>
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
      {bubble ? <LanguageBubble show /> : null}
    </span>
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
