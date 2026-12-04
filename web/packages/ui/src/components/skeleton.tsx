import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "../motion";
import s from "./skeleton.module.css";
import { OutOfSlot, useHandOver, useLoadingTiming } from "./use-loading-timing";

// Skeleton draws the view it is given in the loading look (POLISH.md 「加载」): the page's own components, rendered with
// placeholder data, so the layout is the real one; skeleton.module.css turns every line of text into a pale bar as wide
// as the text, charts, avatars and icons into pale blocks, and keeps the cards' frames and the tables' row lines. The
// drawing is hidden from assistive technology and inert; a status says the view is loading, and a page's level-one
// heading stands while it waits (docs/frontend.md「工程要求」). since is when the look first showed in this wait, when it
// began before this skeleton; standing for a whole slot (the router's pending page), it hands that over as it leaves.
export function Skeleton({ children, page = false, since }: { children: ReactNode; page?: boolean; since?: number }) {
  const [shown] = useState(() => since ?? Date.now());
  useHandOver(() => shown);
  return (
    <>
      <LoadingLabel page={page} />
      <div className={s.skeleton} data-loading="" aria-hidden="true" inert>
        {children}
      </div>
    </>
  );
}

function LoadingLabel({ page }: { page: boolean }) {
  const { t } = useTranslation("common");
  const label = t("state.loading");
  return (
    <>
      {page ? <h1 className={s.srOnly}>{label}</h1> : null}
      <span role="status" className={s.srOnly}>
        {label}
      </span>
    </>
  );
}

// placeholderText stands in for a value not yet read, as long as one usually is; the loading look draws it as a bar,
// so it is never seen as text.
export const placeholderText = (length: number) => "0".repeat(length);

const lineLengths = [44, 38, 30, 22];

// SkeletonLines is the loading look of a view that has not described its own: lines of text of the lengths body text
// runs to, in the type of the place it stands in.
export function SkeletonLines() {
  return (
    <div className={s.lines}>
      {lineLengths.map((length) => (
        <p key={length}>{placeholderText(length)}</p>
      ))}
    </div>
  );
}

// Loading shows a view that waits for its data at the right moments (useLoadingTiming): nothing in the first moments,
// then skeleton (SkeletonLines when the view gives none) in the loading look, then the view, faded in. children is
// called only once pending is over.
export function Loading({
  pending,
  skeleton,
  page = false,
  children,
}: {
  pending: boolean;
  skeleton?: ReactNode;
  page?: boolean;
  children: () => ReactNode;
}) {
  const { phase, since } = useLoadingTiming(pending);
  // Leaving its slot while it shows the look, the view hands the look's clock to what replaces it there.
  useHandOver(() => (phase === "skeleton" ? since : undefined));
  if (phase === "wait") {
    return page ? <LoadingLabel page /> : null;
  }
  return (
    <OutOfSlot>
      {phase === "skeleton" ? (
        <Skeleton page={page} since={since}>
          {skeleton ?? <SkeletonLines />}
        </Skeleton>
      ) : (
        <FadeIn play={phase === "arrived"}>
          <Settled>{children}</Settled>
        </FadeIn>
      )}
    </OutOfSlot>
  );
}

// Settled calls the view's render function in a component of its own, so the hooks that function calls (a page's facts
// reading the format) are counted apart from Loading's, which renders without it while the view waits.
function Settled({ children }: { children: () => ReactNode }) {
  return children();
}

// FadeIn fades its children in once, as they mount, without a wrapper of its own: a wrapper would sit between the
// view and its parent, and break the board's child and sibling selectors (.usb > .qcard, :first-child). Two empty
// templates mark where the children start and end for one layout pass, the elements between them are animated with
// the Web Animations API, and the marks go before the browser paints. The timing is the motion scale's (入水, base).
function FadeIn({ play, children }: { play: boolean; children: ReactNode }) {
  const [marked, setMarked] = useState(play);
  const from = useRef<HTMLTemplateElement>(null);
  const to = useRef<HTMLTemplateElement>(null);
  useLayoutEffect(() => {
    if (!marked) return;
    const timing = { duration: motion.ms.base, easing: motion.ease.inWater };
    for (let at = from.current?.nextElementSibling; at && at !== to.current; at = at.nextElementSibling) {
      // jsdom, where the component tests run, has no Web Animations.
      at.animate?.([{ opacity: 0 }, { opacity: 1 }], timing);
    }
    setMarked(false);
  }, [marked]);
  return (
    <>
      {marked ? <template ref={from} /> : null}
      {children}
      {marked ? <template ref={to} /> : null}
    </>
  );
}
