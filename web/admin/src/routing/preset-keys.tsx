import type { AdminSchemas } from "@axiom/api";
import { systemPreset } from "@axiom/app";
import { useFormat } from "@axiom/ui";
import { useTranslation } from "react-i18next";

// PresetKeys is how many keys of every account are bound to the preset, or that none is. A node that does not count them,
// and the system preset, give no number: that is said, not shown as none.
export function PresetKeys({ preset }: { preset: AdminSchemas["RoutingPreset"] }) {
  const { t } = useTranslation();
  const format = useFormat();
  if (preset.id === systemPreset) {
    return t("routingPresets.keys.system");
  }
  if (preset.keys === undefined) return t("routingPresets.keys.unknown");
  return preset.keys === 0
    ? t("routingPresets.keys.none")
    : t("routingPresets.keys.count", { count: preset.keys, keys: format.number(preset.keys) });
}
