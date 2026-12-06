import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

// The title of the page shown, for a frame that writes it in its own bar (the admin's phone bar, adShell's ad-p).
let shown: string | undefined;
const listeners = new Set<() => void>();
const tell = (next: string | undefined) => {
  shown = next;
  for (const listener of listeners) listener();
};

export function useShownTitle() {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => shown,
  );
}

// usePageTitle names the browser tab after the page shown, so tabs can be told apart and a screen reader announces the
// page (WCAG 2.4.2). Without a page it leaves the title alone, for a component that is a whole page only sometimes.
export function usePageTitle(page: string | undefined) {
  const { t } = useTranslation("common");
  const brand = t("brand");
  useEffect(() => {
    if (page === undefined) {
      return;
    }
    document.title = `${page} · ${brand}`;
    tell(page);
    return () => {
      if (shown === page) tell(undefined);
    };
  }, [page, brand]);
}
