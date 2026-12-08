import { State } from "./parts";
import { usePresetsHold } from "./routing-hold";

// SuspendedNotice says at the top of the page, where a touch screen has no tooltip, why its controls are disabled.
export function SuspendedNotice() {
  const { title } = usePresetsHold();
  return title ? (
    <p role="status">
      <State tone="warn">{title}</State>
    </p>
  ) : null;
}
