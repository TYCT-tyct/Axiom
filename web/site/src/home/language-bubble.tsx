import {
  browserLanguage,
  type Language,
  locales,
  motion,
  readStored,
  switchLanguage,
  usePresence,
  writeStored,
} from "@axiom/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import s from "./language-bubble.module.css";

// How long after the page opens the bubble comes up (topbar design: 打开 0.9 秒后).
export const bubbleDelay = 900;
// Set once the bubble has been dismissed or used: it is offered once per browser.
const seenKey = "axiom.languageBubble";

// LanguageBubble offers a guest the browser's first language the page offers when the page is in another (topbar
// design 「没登录时的语言和深浅」): under the language button, in the browser's language, with a way to switch. A press
// elsewhere or Escape dismisses it; either way it is not offered again in this browser. show is false for a member or a
// visitor not yet known.
export function LanguageBubble({ show }: { show: boolean }) {
  const { t, i18n } = useTranslation();
  const page = i18n.language as Language;
  const [offer, setOffer] = useState<Language>();
  const ref = useRef<HTMLDivElement>(null);
  // the language stays for the way out, after the offer has gone
  const [said, setSaid] = useState<Language>();
  const presence = usePresence(offer !== undefined, motion.ms.hover);
  useEffect(() => {
    setOffer(undefined);
    const browser = browserLanguage();
    if (!show || !browser || browser === page || readStored(seenKey) !== null) return;
    const timer = window.setTimeout(() => {
      setOffer(browser);
      setSaid(browser);
    }, bubbleDelay);
    return () => window.clearTimeout(timer);
  }, [show, page]);
  useEffect(() => {
    if (!offer) return;
    const dismiss = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
        writeStored(seenKey, "1");
        setOffer(undefined);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [offer]);
  if (!presence.mounted || !said) return null;
  return (
    <div
      ref={ref}
      className={s.bubble}
      role="status"
      lang={locales[said]}
      data-leaving={presence.leaving || undefined}
      inert={presence.leaving || undefined}
    >
      <p>{t("bubble.text", { lng: said })}</p>
      <button
        type="button"
        className={s.go}
        onClick={() => {
          writeStored(seenKey, "1");
          setOffer(undefined);
          switchLanguage(said, page);
        }}
      >
        {t("bubble.go", { lng: said })}
      </button>
    </div>
  );
}
