import Wide from "@axiom/boards/Site/regions/Shell";
import Narrow from "@axiom/boards/SitePhone/regions/Shell";
import { arrivedWhole, held, peekReturn, useEffectModule } from "@axiom/fx";
import type { Sea } from "@axiom/fx/sea";
import { motion } from "@axiom/ui";
import type { TFunction } from "i18next";
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDeparture, useFrameBehaviour } from "./behaviour";
import { BrandPlaces } from "./brand";
import { FloorContext, useClawd } from "./clawd";
import { Eggs } from "./eggs";
import { useHomeNav } from "./home-nav";
import { HomeLanguageBubble, offerable } from "./language-bubble";
import { links } from "./links";
import { useConfirmedGuest } from "./public-session";
import { useScheme } from "./scheme";
import { WhaleContext } from "./screens";
import { useSignIn } from "./sign-in";
import { type Join, useSite } from "./site-context";
import { useSwitches } from "./switches";
import { useWhale } from "./whale";
import { type BoardKey, sections, words } from "./words";

const loadSea = () => import("@axiom/fx/sea");

// The board's script gives the frame these from its own palette (themeOf); here they are the tokens they stand for.
// --fw is the frame's width, which the wide layout's margins follow.
const frameVars = [
  "--panel: var(--n2)",
  "--accent: var(--accentT)",
  "--veilStrong: light-dark(color-mix(in srgb, var(--n1) 78%, transparent), color-mix(in srgb, var(--n1) 72%, transparent))",
  "--fw: 100vw",
].join("; ");

const depthText = (depth: number) => (depth === 0 ? "0 m" : `−${depth.toLocaleString("en-US")} m`);

// The frame's words the switches' engine rewrites, in the language the page opened in, where its links go, and the
// site's name for the island's mark.
const frameText = (word: (key: BoardKey) => string, language: string, name: string) => ({
  search: word(words.search),
  models: word(words.models),
  rank: word(words.rank),
  language,
  signIn: word(words.signIn),
  signUp: word(words.signUp),
  home: links.home,
  islandLabel: name,
  docsHref: links.docs,
  signInHref: links.signIn,
  signUpHref: links.signUp,
  menuDocsHref: links.docs,
  menuSignInHref: links.signIn,
  menuSignUpHref: links.signUp,
  sheetSignUpHref: links.signUp,
});

// The frame's width for the stylesheet (--fw), and from 700 wide on the narrow layout the tablet attribute (data-tab:
// the steps and trust screens take their side-by-side form, the connect screen drops its cable) (Site.logic.html fw).
function useFrameLayout(root: RefObject<HTMLElement | null>, wide: boolean) {
  useEffect(() => {
    const frame = root.current;
    const ho = frame?.querySelector<HTMLElement>(".ho");
    if (!frame || !ho) return;
    const mark = () => {
      const width = frame.clientWidth;
      if (width > 0) ho.style.setProperty("--fw", `${width}px`);
      if (!wide) ho.toggleAttribute("data-tab", width >= 700);
    };
    mark();
    const resized = new ResizeObserver(mark);
    resized.observe(frame);
    return () => resized.disconnect();
  }, [root, wide]);
}

// The header's, the island's and the menu's ways to register are offered only once the site has said it takes new
// users: a site that takes nobody new, or one that has not answered yet, offers signing in (the screens
// below lead there instead, links.ts joinHref). Their words are the switches' engine's, which writes "register" into
// them whatever the page says, so they are taken out rather than reworded.
function useRegistration(root: RefObject<HTMLElement | null>, join: Join) {
  const closed = join === "closed" || join === "unknown";
  useLayoutEffect(() => {
    for (const way of root.current?.querySelectorAll<HTMLElement>(`a[href="${links.signUp}"]:not(.under *)`) ?? [])
      way.style.display = closed ? "none" : "";
  }, [root, closed]);
}

// What the switches' engine sets, until it is loaded: it starts from them, and keeps them the same itself.
function useFrameAttrs(
  root: RefObject<HTMLElement | null>,
  sea: RefObject<Sea | null>,
  language: string,
  scheme: "light" | "dark",
  themeLabel: string,
) {
  useLayoutEffect(() => {
    const frame = root.current;
    if (!frame) return;
    frame.lang = language;
    frame.dataset.eff = scheme;
    frame.querySelector(".bar .theme")?.setAttribute("aria-label", themeLabel);
    sea.current?.engine.setLight(scheme === "light");
  }, [root, sea, language, scheme, themeLabel]);
}

// A page come to by the tiles transition is whole once its sea is drawn: the sign-in page held over it lets go then.
// A sea later than the hold (crossing.ts) fades in on the page rather than appear all at once.
function useWholeWithSea(sea: Sea | null, returning: boolean) {
  useEffect(() => {
    if (!sea) return;
    if (returning && !held())
      sea.engine.canvas.animate({ opacity: [0, 1] }, { duration: motion.ms.slow, easing: motion.ease.inWater });
    const frame = requestAnimationFrame(() => arrivedWhole());
    return () => cancelAnimationFrame(frame);
  }, [sea, returning]);
}

// The holes of the frame the page fills as it scrolls: the header turning solid, the island (open while pointed at, or
// while a menu opened from it is open), the menu sheet and the section the reader is in.
function frameValues(
  scheme: "light" | "dark",
  setCanvas: (canvas: Element | null) => void,
  scroll: ReturnType<typeof useFrameBehaviour>["scroll"],
  island: boolean,
  menu: boolean,
  t: TFunction<"site">,
) {
  return {
    modeCls: scheme,
    vars: frameVars,
    setCanvas,
    barCls: scroll.solid ? "away" : "",
    islCls: scroll.solid ? (scroll.bottom ? "on hide" : `on${island ? " open" : ""}`) : "",
    secTxt: t(`sections.${sections[scroll.sec]?.name ?? "surface"}`),
    depthTxt: depthText(scroll.depth),
    sheetCls: menu ? "on" : "",
    sheetHide: !menu,
    ...Object.fromEntries(sections.map((_, i) => [`t${i}`, i === scroll.sec ? "on" : ""])),
  };
}

// SiteFrame is the home page's frame as the board draws it: the sea, the header with the language and theme switches,
// and the island, around the scroller children go in. The board's behaviours run on it (behaviour.ts), and
// its engines through packages/fx: the sea and Clawd (clawd.ts) after the first content, the switches when first used
// (switches.ts), the departure to the console's sign-in pages when a [data-go] link is first pressed (behaviour.ts).
//
// The switches' engine rewrites the header's and the first screen's words in place, decoding them into the chosen
// language. So React writes those words once, in the language the page opened in, and never again: they are the
// regions' text props, fixed at mount. The other words follow the language as usual.
export function SiteFrame({
  wide,
  met,
  onSigning,
  children,
}: {
  wide: boolean;
  met: RefObject<boolean>;
  onSigning: (up: boolean) => void;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const scheme = useScheme();
  const [opened] = useState(() => i18n.getFixedT(i18n.language));
  const root = useRef<HTMLElement | null>(null);
  const setCanvas = useCallback((canvas: Element | null) => {
    root.current = canvas?.closest<HTMLElement>(".tr") ?? null;
  }, []);
  // the sea, and once it is up the eggs that play on it; a page come back to from the sign-in pages is drawn settled,
  // with no entrance to wait for, so its sea is asked for at once rather than come up a moment after the rest
  const [seaUp, setSeaUp] = useState<Sea | null>(null);
  const [returning] = useState(peekReturn);
  const sea = useEffectModule(
    root,
    loadSea,
    (module, frame) => {
      const started = module.startSea(frame, frame.querySelector(".hs") ?? frame, scheme === "light");
      setSeaUp(started);
      return started;
    },
    returning,
  );
  useWholeWithSea(seaUp, returning);
  const chooseLanguage = useSwitches(root, sea);
  // the session is read only when the browser's language bubble has something to offer
  const guest = useConfirmedGuest(offerable(i18n.language === "en" ? "en" : "zh"));
  const signIn = useSignIn(root, sea, seaUp !== null, onSigning);
  useDeparture(root, sea, signIn.enter);
  const whale = useWhale(root, sea, met, { narrow: !wide, dark: scheme === "dark" });
  const floor = useClawd(root, sea, { narrow: !wide, dark: scheme === "dark" });
  const { scroll, island, menu } = useFrameBehaviour(root, wide);
  const nav = useHomeNav(root);
  useFrameLayout(root, wide);
  const { brand, name, join } = useSite();
  const language = i18n.language === "en" ? "en" : "zh-CN";
  useFrameAttrs(root, sea, language, scheme, scheme === "dark" ? t("theme.toLight") : t("theme.toDark"));

  useRegistration(root, join);
  const board = (key: BoardKey) => t(`board.${key}`);
  const values = frameValues(scheme, setCanvas, scroll, island || nav.heldIsland, menu, t);
  const text = frameText((key) => opened(`board.${key}`), opened("language"), name);
  return (
    <>
      <WhaleContext value={whale.meet}>
        <FloorContext value={floor}>
          {wide ? (
            <Wide t={board} values={values} text={text}>
              {children}
            </Wide>
          ) : (
            <Narrow t={board} values={{ ...values, ...nav.values }} text={{ ...text, ...nav.text }}>
              {children}
            </Narrow>
          )}
        </FloorContext>
      </WhaleContext>
      {nav.element}
      {/* measured again with each layout, whose bar is another */}
      <HomeLanguageBubble key={String(wide)} root={root} guest={guest} onSwitch={chooseLanguage} />
      <BrandPlaces root={root} logoUrl={brand?.logo_url} name={name} />
      <Eggs root={root} sea={seaUp} whale={whale.call} />
      {signIn.element}
    </>
  );
}
