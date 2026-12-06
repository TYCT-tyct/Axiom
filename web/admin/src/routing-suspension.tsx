import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { State } from "./parts";
import { routingSuspensionQuery } from "./queries";

// usePresetsHold is what a control that changes presets, defaults or keys' presets takes while the platform's switch on
// routing presets is on (docs/domains/routing.md「滚动发布、失败与性能」): the node refuses the change, so the control is
// disabled and says why. A node without the switch never holds.
export function usePresetsHold() {
  const { t } = useTranslation();
  const { data } = useQuery(routingSuspensionQuery);
  return data?.suspended ? { disabled: true, title: t("routingPresets.suspension.held") } : {};
}

// SuspendedNotice says at the top of the page, where a touch screen has no tooltip, why its controls are disabled.
export function SuspendedNotice() {
  const { title } = usePresetsHold();
  return title ? (
    <p role="status">
      <State tone="warn">{title}</State>
    </p>
  ) : null;
}
