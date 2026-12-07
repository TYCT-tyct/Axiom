import { PageTabs as LinkedTabs, type PageTab, Tooltip, usePageTitle } from "@axiom/ui";
import { type ReactNode, type Ref, useId } from "react";

type Heading = {
  title: string;
  lede?: string;
  tag?: ReactNode;
  actions?: ReactNode;
  scope?: { label: string; tip: string };
};

export function PageBody({
  route,
  toolbarRef,
  tabs,
  children,
  ...heading
}: Heading & { route?: string; toolbarRef?: Ref<HTMLDivElement>; tabs?: ReactNode; children?: ReactNode }) {
  usePageTitle(heading.title);
  return (
    <section className="qpg adpg" data-route={route}>
      <div
        className="qph adph"
        data-page-head=""
        data-title-only={
          (!heading.lede && !heading.tag && !heading.scope && !heading.actions && !toolbarRef) || undefined
        }
      >
        <div className="qpht">
          <div className="qptl">
            <h1>{heading.title}</h1>
            {heading.tag}
            {heading.scope && (
              <span className="adpsc">
                <Tooltip text={heading.scope.tip}>{heading.scope.label}</Tooltip>
              </span>
            )}
          </div>
          {heading.lede && <p>{heading.lede}</p>}
        </div>
        <div className="qpa">
          {heading.actions}
          {toolbarRef && <div ref={toolbarRef} data-head-toolbar="" />}
        </div>
      </div>
      {tabs}
      <div className="adbody">{children}</div>
    </section>
  );
}

// Linked tabs keep the router destination, modified clicks, roving focus and selection animation.
export function PageTabs(props: { label: string; items: readonly PageTab[] }) {
  return <LinkedTabs {...props} appearance="admin" />;
}

const cardClasses = {
  plain: "qcard",
  exchange: "qcard adfx",
  inbox: "qcard rows adcard adibx",
  rows: "qcard rows adcard",
  flush: "qcard flush adcard",
  preset: "qcard rows adcard adpre",
  table: "qcard flush adtc",
  plan: "qcard adplan",
  planOff: "qcard adplan off",
};

export function AdminCard({
  id,
  title,
  lede,
  actions,
  scope,
  layout = "rows",
  foot,
  children,
}: Partial<Heading> & {
  id?: string;
  layout?: keyof typeof cardClasses;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section id={id} className={cardClasses[layout]} aria-labelledby={title ? heading : undefined}>
      {(title || lede || actions || scope) && (
        <div className="qch">
          <div>
            {title && <h2 id={heading}>{title}</h2>}
            {lede && <p>{lede}</p>}
          </div>
          {scope && (
            <span className="adscope">
              <Tooltip text={scope.tip}>{scope.label}</Tooltip>
            </span>
          )}
          {actions}
        </div>
      )}
      {children}
      {foot &&
        (layout === "plan" || layout === "planOff" ? (
          <div className="adplf">{foot}</div>
        ) : (
          <footer className="adtfoot">{foot}</footer>
        ))}
    </section>
  );
}

export function DrawerSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="adsec">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

type FactRows = readonly (readonly [string, ReactNode, string?])[];

export function DrawerFacts({ rows }: { rows: FactRows }) {
  return (
    <dl className="adfs">
      {rows.map(([label, value, key]) => (
        <div key={key ?? label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Facts({ title, actions, rows }: { title?: string; actions?: ReactNode; rows: FactRows }) {
  const facts = <DrawerFacts rows={rows} />;
  return title || actions ? (
    <AdminCard title={title} actions={actions}>
      {facts}
    </AdminCard>
  ) : (
    facts
  );
}
