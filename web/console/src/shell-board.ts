import { useBoardMedia } from "@axiom/ui";
import { lazyRouteComponent } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { phoneWidth } from "./board-interaction";

// The shell's two forms, each a chunk of its own, so the first screen carries the one the window needs and the other
// comes when the window crosses phoneWidth. Like the pages' chunks, a chunk that cannot be loaded reloads the page once.
export const boards = {
  wide: lazyRouteComponent(() => import("@axiom/boards/AxApp/regions/Shell")),
  phone: lazyRouteComponent(() => import("@axiom/boards/AxAppPhone/regions/Shell")),
};
type Form = keyof typeof boards;

// preloadShell asks for the form the window needs as the app starts, so it loads with the first page and the messages
// instead of after React's first render.
export function preloadShell() {
  void boards[phoneWidth.matches() ? "phone" : "wide"].preload?.();
}

// useShellForm is the form to draw. After the window crosses phoneWidth it stays the one shown until the other's code
// is here, so the shell is never drawn empty.
export function useShellForm(): Form {
  const wanted: Form = useBoardMedia(phoneWidth) ? "phone" : "wide";
  const [shown, setShown] = useState(wanted);
  useEffect(() => {
    if (shown === wanted) return;
    let current = true;
    void (async () => {
      await boards[wanted].preload?.();
      if (current) setShown(wanted);
    })();
    return () => {
      current = false;
    };
  }, [shown, wanted]);
  return shown;
}
