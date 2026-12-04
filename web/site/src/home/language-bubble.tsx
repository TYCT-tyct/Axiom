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
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import s from "./language-bubble.module.css";

// How long after the page opens the bubble comes up (topbar design: 打开 0.9 秒后).
export const bubbleDelay = 900;
// Set once the bubble has been dismissed or used: it is offered once per browser.
const seenKey = "axiom.languageBubble";

// LanguageBubble offers a guest the browser's first language the page offers when the page is in another (topbar
// design 「没登录时的语言和深浅」): under the language button, in the browser's language, with a way to switch. A press
// elsewhere or Escape dismisses it; either way it is not offered again in this browser. show is false for a member or a
// visitor not yet known. onSwitch is how the page changes its language; by default the bars' rewrite (switchLanguage).
export function LanguageBubble({
  show,
  onSwitch = (to, from) => switchLanguage(to, from),
}: {
  show: boolean;
  onSwitch?: (to: Language, from: Language) => void;
}) {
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
          onSwitch(said, page);
        }}
      >
        {t("bubble.go", { lng: said })}
      </button>
    </div>
  );
}

// HomeLanguageBubble is the same bubble on the home page, whose bar is the board's: it is placed in the bar over the
// board's language button (.bar .lang), and switches through the page's own engine (switches.ts). The home page's bar is
// a guest's whoever looks, as it shows the ways in to everyone; a narrow layout keeps its language in the menu, so there
// is no button to stand under and no bubble.
export function HomeLanguageBubble({
  root,
  onSwitch,
}: {
  root: RefObject<HTMLElement | null>;
  onSwitch: (to: Language) => void;
}) {
  const [place, setPlace] = useState<{ bar: HTMLElement; box: DOMRect }>();
  useEffect(() => {
    const bar = root.current?.querySelector<HTMLElement>(".bar");
    const button = bar?.querySelector<HTMLElement>(".lang");
    if (!bar || !button) return;
    const measure = () => {
      const outer = bar.getBoundingClientRect();
      const inner = button.getBoundingClientRect();
      setPlace(
        inner.width === 0
          ? undefined
          : {
              bar,
              box: new DOMRect(inner.left - outer.left, inner.top - outer.top, inner.width, inner.height),
            },
      );
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(bar);
    return () => resized.disconnect();
  }, [root]);
  if (!place) return null;
  const { box } = place;
  return createPortal(
    <span
      className={s.anchor}
      style={
        {
          "--top": `${box.y}px`,
          "--left": `${box.x}px`,
          "--width": `${box.width}px`,
          "--height": `${box.height}px`,
        } as CSSProperties
      }
    >
      <LanguageBubble show onSwitch={onSwitch} />
    </span>,
    place.bar,
  );
}
