import type { ReactNode } from "react";
import s from "./page-head.module.css";
import { usePageTitle } from "./page-title";
import { Tooltip } from "./tooltip";

// PageHead is the head of a page: its level-one heading, which also names the tab, an optional lede and the page's
// actions. A page of one thing may put where it stands beside the title (tag: the admin's channel status). A settings
// page says once beside its title how far its settings reach (scope, the admin's adpsc), its tip saying it in a sentence.
export function PageHead({
  title,
  lede,
  actions,
  tag,
  scope,
}: {
  title: string;
  lede?: string;
  actions?: ReactNode;
  tag?: ReactNode;
  scope?: { label: string; tip: string };
}) {
  usePageTitle(title);
  const heading = <h1 className={s.title}>{title}</h1>;
  return (
    <div className={s.root} data-page-head="">
      <div>
        {tag || scope ? (
          <div className={s.named}>
            {heading}
            {tag}
            {scope ? (
              <span className={s.scope}>
                <Tooltip text={scope.tip}>{scope.label}</Tooltip>
              </span>
            ) : null}
          </div>
        ) : (
          heading
        )}
        {lede ? <p className={s.lede}>{lede}</p> : null}
      </div>
      {actions ? <div className={s.actions}>{actions}</div> : null}
    </div>
  );
}
