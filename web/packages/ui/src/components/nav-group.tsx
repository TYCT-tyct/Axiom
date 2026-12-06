import type { ReactNode } from "react";
import { adminBoard as a } from "../board-classes";

// NavGroup is one named group of a navigation (adNavHtml's .adnvg and .adng in admin_core.js): its name above its
// links, or, when the name is not shown (the icon rail), a thin line between it and the group before. tiles lays the
// links out three to a row, as the phone's more sheet does.
export function NavGroup({
  label,
  tall = false,
  children,
}: {
  label: string;
  // The settings sidebar's names stand 28 high where the main one's stand 26.
  tall?: boolean;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: A navigation group has links and no form controls.
    <div role="group" aria-label={label} className={tall ? a.qnvg : a.group}>
      <span className={a.adng} aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}
