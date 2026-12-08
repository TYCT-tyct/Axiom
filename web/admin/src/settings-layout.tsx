import type { AdminSchemas } from "@axiom/api";
import { SettingsFrame } from "@axiom/boards/ds";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { CardsContext, useCardRegistry } from "./settings-cards";
import { type SettingDrafts, SettingsSubmit } from "./settings-drafts";
import { SettingsRail } from "./settings-rail";
import type { SettingKey, SettingsPage } from "./settings-registry";

// SettingsLayout is the body of a settings page: its cards in a column at most 840 wide, and beside them, on a computer,
// the column that tells the page's cards, what is not yet submitted and what was last changed (the design's 右边一栏),
// the whole at most 1120 wide. The drafts are the page's one set: the column and the bar at the bottom show the same ones
// and open the same dialog. siteId is the site the page writes for, where it writes for one.
export function SettingsLayout<K extends SettingKey>({
  drafts,
  page,
  siteId,
  children,
}: {
  drafts: SettingDrafts<K>;
  page: SettingsPage;
  siteId?: AdminSchemas["SiteId"];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { cards, rows, registry } = useCardRegistry();
  const review = () => {
    drafts.resetOutcomes();
    setOpen(true);
  };
  return (
    <CardsContext.Provider value={registry}>
      <SettingsFrame
        railLabel={t("rail.label")}
        rail={<SettingsRail drafts={drafts} page={page} siteId={siteId} cards={cards} rows={rows} review={review} />}
      >
        {children}
      </SettingsFrame>
      <SettingsSubmit drafts={drafts} open={open} onOpenChange={setOpen} />
    </CardsContext.Provider>
  );
}
