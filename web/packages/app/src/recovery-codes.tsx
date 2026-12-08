import type { Schemas } from "@axiom/api";
import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { identityOf, useCachedSession } from "./session";

type Change = Schemas["FactorChange"];

// The dialog is code of its own, loaded the first time there are codes to show, not with the first screen of every page
// this host is on. @axiom/app's main entry stays free of the router (tanstack.tsx), so this is React's lazy, as the
// other parts loaded on demand outside the routes are.
const loadDialog = () => import("./recovery-codes-dialog");
const RecoveryCodes = lazy(loadDialog);

const ShowCodes = createContext<((change: Change, identity: string) => void) | null>(null);
const HideCodes = createContext<((hidden: boolean) => void) | null>(null);

// RecoveryCodesHost shows the recovery codes of a changed factor above everything in it. The codes belong to the person
// signed in: when the browser passes to another person (another tab signs out and someone else signs in), the dialog
// closes and the codes leave memory, because this host outlives the pages. The session itself rotating is how these
// codes were made, so the host follows the person, not the token. The caller names the person it asked for the change
// as, captured before the request went out: this host must not read the session when the answer lands, because by then
// another tab may have signed someone else in. While a page holds them hidden (useHideRecoveryCodes), the codes stay
// here, off screen, and come back when it goes, if the person is still the one who asked.
export function RecoveryCodesHost({ children }: { children: ReactNode }) {
  const identity = identityOf(useCachedSession());
  const [shown, setShown] = useState<{ change: Change; identity: string } | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setShown((held) => (held && held.identity !== identity ? null : held));
  }, [identity]);
  const show = useCallback((change: Change, asked: string) => setShown({ change, identity: asked }), []);
  const visible = !hidden && shown && shown.identity === identity ? shown.change : null;
  return (
    <ShowCodes value={show}>
      <HideCodes value={setHidden}>{children}</HideCodes>
      {visible ? (
        <Suspense fallback={null}>
          <RecoveryCodes change={visible} onClose={() => setShown(null)} />
        </Suspense>
      ) : null}
    </ShowCodes>
  );
}

// useHideRecoveryCodes keeps the codes off screen while hidden holds: a page that may be open to another person than the
// one signed in (the console's reset page) holds them. A layout effect, so they are gone before that page is painted.
export function useHideRecoveryCodes(hidden: boolean) {
  const hide = use(HideCodes);
  if (!hide) {
    throw new Error("useHideRecoveryCodes is used outside a RecoveryCodesHost");
  }
  useLayoutEffect(() => {
    hide(hidden);
    return () => hide(false);
  }, [hide, hidden]);
}

// Whatever can show codes asks for the dialog's code as it mounts, before any request that mints codes goes out: the
// codes are shown once, so the dialog's code must already be here when they arrive, not fail to load then.
export function useShowCodes() {
  const show = use(ShowCodes);
  if (!show) {
    throw new Error("useShowCodes is used outside a RecoveryCodesHost");
  }
  useEffect(() => {
    loadDialog().catch(() => undefined);
  }, []);
  return show;
}

// useShowRecoveryCodes shows the codes a factor change made, above the page, until the person says they have kept them.
// A page that caused the change calls it; the dialog adopts the new session when it closes.
export function useShowRecoveryCodes() {
  return useShowCodes();
}
