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
import { confirmGuest } from "./public-session";

// How long after the page opens the bubble comes up (topbar design: 打开 0.9 秒后).
export const bubbleDelay = 900;
// Set once the bubble has been dismissed or used: it is offered once per browser.
const seenKey = "axiom.languageBubble";

// useOffer is the language the bubble offers on a page in this language: the browser's first language the page offers,
// when it is another and the bubble has not been dismissed in this browser, from 0.9s after the page opens and, with
// confirm, once confirm (asked then, not before) says the visitor is a guest. said keeps the language for the way out.
function useOffer(show: boolean, page: Language, confirm?: (signal: AbortSignal) => Promise<boolean>) {
  const [offer, setOffer] = useState<Language>();
  const [said, setSaid] = useState<Language>();
  useEffect(() => {
    setOffer(undefined);
    const browser = browserLanguage();
    if (!show || !browser || browser === page || readStored(seenKey) !== null) return;
    const call = new AbortController();
    const offerIt = () => {
      setOffer(browser);
      setSaid(browser);
    };
    const timer = window.setTimeout(() => {
      if (!confirm) return offerIt();
      void confirm(call.signal).then((guest) => guest && !call.signal.aborted && offerIt());
    }, bubbleDelay);
    return () => {
      window.clearTimeout(timer);
      call.abort();
    };
  }, [show, page, confirm]);
  return { offer, said, close: () => setOffer(undefined) };
}

// LanguageBubble offers a guest the browser's first language the page offers when the page is in another (topbar
// design 「没登录时的语言和深浅」): under the language button, in the browser's language, with a way to switch. A press
// elsewhere or Escape dismisses it; either way it is not offered again in this browser, and nothing is kept before it has
// been offered. show is true only where the bubble is drawn, for a guest the server confirmed or one confirm, asked when
// the 0.9s are up, says is. onSwitch is how the page changes its language; by default the bars' rewrite (switchLanguage).
export function LanguageBubble({
  show,
  confirm,
  onSwitch = (to, from) => switchLanguage(to, from),
}: {
  show: boolean;
  confirm?: (signal: AbortSignal) => Promise<boolean>;
  onSwitch?: (to: Language, from: Language) => void;
}) {
  const { t, i18n } = useTranslation();
  const page = i18n.language as Language;
  const { offer, said, close } = useOffer(show, page, confirm);
  const ref = useRef<HTMLDivElement>(null);
  const presence = usePresence(offer !== undefined, motion.ms.hover);
  useEffect(() => {
    if (!offer) return;
    const dismiss = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
        writeStored(seenKey, "1");
        close();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [offer]);
  const shown = presence.mounted && said !== undefined;
  // The live region is there, empty, from the start, so a screen reader hears the offer when it is written into it; the
  // bubble around it is drawn only while the offer is made.
  return (
    <div
      ref={ref}
      className={shown ? s.bubble : s.idle}
      lang={said ? locales[said] : undefined}
      data-leaving={presence.leaving || undefined}
      inert={presence.leaving || undefined}
    >
      <p role="status">{shown ? t("bubble.text", { lng: said }) : ""}</p>
      {shown ? (
        <button
          type="button"
          className={s.go}
          onClick={() => {
            writeStored(seenKey, "1");
            close();
            onSwitch(said, page);
          }}
        >
          {t("bubble.go", { lng: said })}
        </button>
      ) : null}
    </div>
  );
}

// HomeLanguageBubble is the same bubble on the home page, whose bar is the board's: it is placed in the bar over the
// board's language button (.bar .lang), and switches through the page's own engine (switches.ts). The page does not
// read the session otherwise, so it is read when the bubble is due (confirmGuest), and only where the button is shown:
// a layout that keeps its language in the menu has no button to stand under, mounts no bubble and reads nothing.
// below this width the bar is a phone's, too narrow to hang the bubble under the button alone (topbar design .tbbub)
const narrowBar = 640;

export function HomeLanguageBubble({
  root,
  onSwitch,
}: {
  root: RefObject<HTMLElement | null>;
  onSwitch: (to: Language) => void;
}) {
  const [place, setPlace] = useState<{ bar: HTMLElement; box: DOMRect; narrow: boolean }>();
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
          : outer.width < narrowBar
            ? // a phone's bar: the bubble spans the bar 12px in from each side, under the button's row
              { bar, narrow: true, box: new DOMRect(12, inner.top - outer.top, outer.width - 24, inner.height) }
            : {
                bar,
                narrow: false,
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
      data-narrow={place.narrow || undefined}
      style={
        {
          "--top": `${box.y}px`,
          "--left": `${box.x}px`,
          "--width": `${box.width}px`,
          "--height": `${box.height}px`,
        } as CSSProperties
      }
    >
      <LanguageBubble show confirm={confirmGuest} onSwitch={onSwitch} />
    </span>,
    place.bar,
  );
}
