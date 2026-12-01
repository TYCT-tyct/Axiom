import Wide from "@axiom/boards/AxApp/regions/Plugins";
import wideEn from "@axiom/boards/AxApp/regions/Plugins.en";
import wideZh from "@axiom/boards/AxApp/regions/Plugins.zh";
import Phone from "@axiom/boards/AxAppPhone/regions/Plugins";
import phoneEn from "@axiom/boards/AxAppPhone/regions/Plugins.en";
import phoneZh from "@axiom/boards/AxAppPhone/regions/Plugins.zh";
import { PageFrame, Tag, Text, usePageTitle } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { type BoardSlice, DrawnSlice, useWide } from "../board";
import "../locales/lazy/plugins";

// The ids a request may name today (internal/protocol/plugins.go applyPlugin), so the snippet below the cards is a
// request the gateway accepts. The board's own snippet names code, which the gateway refuses with 400.
const snippet = '"plugins": [{ "id": "web" }, { "id": "response-healing", "enabled": false }]';

const slice: BoardSlice = {
  wide: { Region: Wide, en: wideEn, zh: wideZh },
  phone: { Region: Phone, en: phoneEn, zh: phoneZh },
};

// Plugins is the board's plugins page (#816, owner decision 3): the cards and the snippet as drawn. The switches are
// disabled and the page says the function is coming; no count is drawn because the console API has no per-plugin
// figure. The page reads nothing, so it has no loading, empty or error state to show.
export default function Plugins() {
  const { t, i18n } = useTranslation();
  const wide = useWide();
  const english = (i18n.resolvedLanguage ?? i18n.language).startsWith("en");
  usePageTitle(t("nav.plugins"));
  const badge = <Tag>{t("plugins.pending")}</Tag>;
  const props = { badge, code: snippet };
  return (
    <PageFrame>
      <DrawnSlice slice={slice} wide={wide} english={english} props={props} />
      <Text tone="muted">{t("plugins.pendingNote")}</Text>
      <Text tone="muted">{t("plugins.snippetNote")}</Text>
    </PageFrame>
  );
}
