import { followSystem } from "@axiom/ui";
import { createContext, type ReactNode, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type Brand, useSiteState } from "../shell";
import styles from "./models-frame.module.css";
import { useModelsSignIn } from "./models-sign-in";
import { useVisitor, type Visitor } from "./public-session";
import { type PublicPage, Topbar } from "./topbar";

// What the frame has read that its page needs too: who is looking, and the site's name and settings, read once for both.
export const ShellContext = createContext<{ visitor: Visitor; name: string; brand?: Brand }>({
  visitor: { status: "pending" },
  name: "",
});

// SiteShell is the website's frame for its pages other than the home page: the bar (topbar.tsx), the page, and the
// footer. The pages are plain links, not a client router, because the website has only a few pages and each opens as
// its own document. The models pages end in a footer of their own, so they leave the frame's out.
export function SiteShell({
  page,
  footer = true,
  children,
}: {
  page: PublicPage;
  footer?: boolean;
  children: ReactNode;
}) {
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
      <main className={styles.main}>
        <ShellContext value={{ visitor, name, brand }}>{children}</ShellContext>
      </main>
      {footer ? <footer className={styles.footer}>{t("footer")}</footer> : null}
      {signIn.element}
    </div>
  );
}
