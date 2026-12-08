import { can, useSession } from "@axiom/app";
import { ActionButton } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { usePresetsHold } from "../routing-hold";

// The button at the head of the page: a preset or a source class is made from there, on the tab that lists them.
export default function HeadAction({
  tab,
  onPreset,
  onSource,
  sourcesFull,
  sourcesRead,
}: {
  tab: "presets" | "sources";
  onPreset: () => void;
  onSource: () => void;
  sourcesFull: boolean;
  sourcesRead: boolean;
}) {
  const { t } = useTranslation();
  const hold = usePresetsHold();
  const manage = can(useSession(), "sites.manage");
  if (tab === "presets" && manage) {
    return (
      <ActionButton variant="pri" icon="plus" onClick={onPreset} {...hold}>
        {t("routingPresets.newPreset")}
      </ActionButton>
    );
  }
  if (tab !== "sources" || !sourcesRead) return null;
  return (
    <ActionButton
      variant="pri"
      icon="plus"
      disabled={sourcesFull}
      title={sourcesFull ? t("sourceClasses.limitReached") : undefined}
      onClick={onSource}
    >
      {t("sourceClasses.add")}
    </ActionButton>
  );
}
