import Wide from "@axiom/boards/AxApp/regions/Plugins";
import wideEn from "@axiom/boards/AxApp/regions/Plugins.en";
import wideZh from "@axiom/boards/AxApp/regions/Plugins.zh";
import Phone from "@axiom/boards/AxAppPhone/regions/Plugins";
import phoneEn from "@axiom/boards/AxAppPhone/regions/Plugins.en";
import phoneZh from "@axiom/boards/AxAppPhone/regions/Plugins.zh";
import { PageFrame, Text, usePageTitle } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { useWide } from "../board";

// The ids a request may name today (internal/protocol/plugins.go applyPlugin), so the snippet below the cards is a
// request the gateway accepts. The board's own snippet names code, which the gateway refuses with 400.
const snippet = (
  <>
    <span className="c2">"plugins"</span>: [{"{ "}
    <span className="c2">"id"</span>: <span className="c2">"web"</span>
    {" }, { "}
    <span className="c2">"id"</span>: <span className="c2">"response-healing"</span>,{" "}
    <span className="c2">"enabled"</span>: <span className="c1">false</span>
    {" }]"}
  </>
);

// Plugins is the board's plugins page (#816, owner decision 3): the cards and the snippet as drawn. The switches are
// disabled and the page says the function is coming; no count is drawn because the console API has no per-plugin
// figure. The page reads nothing, so it has no loading, empty or error state to show.
export default function Plugins() {
  const { t, i18n } = useTranslation();
  const wide = useWide();
  const english = (i18n.resolvedLanguage ?? i18n.language).startsWith("en");
  usePageTitle(t("nav.plugins"));
  const words = (en: Record<string, string>, zh: Record<string, string>) => (key: string) =>
    (english ? en : zh)[key] as string;
  const badge = <span className="qtag">{t("plugins.pending")}</span>;
  const props = { badge, code: snippet };
  return (
    <PageFrame>
      {wide ? (
        <Wide t={words(wideEn, wideZh) as never} {...props} />
      ) : (
        <Phone t={words(phoneEn, phoneZh) as never} {...props} />
      )}
      <Text tone="muted">{t("plugins.pendingNote")}</Text>
      <Text tone="muted">{t("plugins.snippetNote")}</Text>
    </PageFrame>
  );
}
