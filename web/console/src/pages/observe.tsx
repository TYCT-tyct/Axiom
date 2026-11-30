import Wide from "@axiom/boards/AxApp/regions/Observe";
import wideEn from "@axiom/boards/AxApp/regions/Observe.en";
import wideZh from "@axiom/boards/AxApp/regions/Observe.zh";
import Phone from "@axiom/boards/AxAppPhone/regions/Observe";
import phoneEn from "@axiom/boards/AxAppPhone/regions/Observe.en";
import phoneZh from "@axiom/boards/AxAppPhone/regions/Observe.zh";
import { PageFrame, Text, usePageTitle } from "@axiom/ui";
import { type SyntheticEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWide } from "../board";
import { ConnectDialog, destinations } from "../observe-dialog";

// Observe is the board's observability page (#816, owner decision 3): the six destinations as drawn. Connecting is
// coming, so a button opens the dialog the board draws with every field disabled, and nothing is read from it or sent
// anywhere. The page reads nothing, so it has no loading, empty or error state to show.
export default function Observe() {
  const { t, i18n } = useTranslation();
  const wide = useWide();
  const english = (i18n.resolvedLanguage ?? i18n.language).startsWith("en");
  const [open, setOpen] = useState<string | null>(null);
  usePageTitle(t("nav.observe"));
  const words = (en: Record<string, string>, zh: Record<string, string>) => (key: string) =>
    (english ? en : zh)[key] as string;
  const props = {
    badge: <span className="qtag">{t("observe.pending")}</span>,
    values: {
      open: (event: SyntheticEvent<Element>) => {
        const name = (event.currentTarget as HTMLElement).dataset.ob;
        setOpen(name && name in destinations ? name : null);
      },
    },
  };
  return (
    <PageFrame>
      {wide ? (
        <Wide t={words(wideEn, wideZh) as never} {...props} />
      ) : (
        <Phone t={words(phoneEn, phoneZh) as never} {...props} />
      )}
      <Text tone="muted">{t("observe.pendingNote")}</Text>
      {open ? <ConnectDialog name={open} onClose={() => setOpen(null)} /> : null}
    </PageFrame>
  );
}
