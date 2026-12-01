import "@axiom/boards/AxApp/regions.css";
import ModelsPage from "@axiom/boards/Models/regions/ModelsPage";
import { followSystem } from "@axiom/ui";
import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useSiteState } from "../shell";
import styles from "./models-frame.module.css";
import { useModelsSignIn } from "./models-sign-in";
import { useVisitor } from "./public-session";
import { type PublicPage, Topbar } from "./topbar";
import { useWide } from "./wide";

export function ModelsFrame({ filters, children }: { filters: ReactNode; children: ReactNode }) {
  const { t } = useTranslation("common");
  const wide = useWide();
  return (
    <SiteShell page="models">
      <ModelsPage
        t={String}
        values={{ layout: wide ? "d" : "m" }}
        title={t("publicModels.title")}
        lede={t("publicModels.description")}
        filters={filters}
      />
      {children}
    </SiteShell>
  );
}

// SiteShell is the website's frame for its pages other than the home page: the bar (topbar.tsx), the page, and the
// footer. The pages are plain links, not a client router, because the website has only a few pages and each opens as
// its own document.
export function SiteShell({ page, children }: { page: PublicPage; children: ReactNode }) {
  const { t } = useTranslation();
  const site = useSiteState();
  const brand = site.status === "ready" ? site.brand : undefined;
  const name = brand?.name ?? t("brand", { ns: "common" });
  const shell = useRef<HTMLDivElement>(null);
  const signIn = useModelsSignIn(useCallback(() => shell.current, []));
  const visitor = useVisitor();
  useEffect(followSystem, []);
  return (
    <div className={styles.shell} ref={shell}>
      <Topbar
        page={page}
        visitor={visitor}
        name={name}
        logoUrl={brand?.logo_url}
        join={brand?.registration === "open" || brand?.registration === "invite"}
        ask={brand?.contact_url}
        onSignIn={signIn.enter}
      />
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>{t("footer")}</footer>
      {signIn.element}
    </div>
  );
}
