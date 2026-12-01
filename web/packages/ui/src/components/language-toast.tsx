import i18next from "i18next";
import { useState, useSyncExternalStore } from "react";
import { languageNames, locales } from "../i18n";
import { lastLanguageChange, subscribeLanguageChange, undoLanguage, undoMs } from "../language";
import { Toast } from "./toast";

// LanguageToast offers, for five seconds after a signed-in person changes the language, to change it back (topbar
// board). It is written in the language left, so someone who picked a language they cannot read still reads it.
export function LanguageToast() {
  const change = useSyncExternalStore(subscribeLanguageChange, lastLanguageChange);
  const [gone, setGone] = useState<number | null>(null);
  if (!change || gone === change.at) return null;
  const t = i18next.getFixedT(change.from, "common");
  return (
    <div lang={locales[change.from]}>
      <Toast
        key={change.at}
        kind="info"
        message={t("preferences.switched", { name: languageNames[change.to] })}
        duration={undoMs}
        action={{ label: t("preferences.undo"), onClick: () => undoLanguage() }}
        onDismiss={() => setGone(change.at)}
      />
    </div>
  );
}
