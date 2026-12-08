import { Glyph } from "@axiom/ui";
import type { ReactNode } from "react";

// What users see now, as the board's adPg_ann draws it: the console's top banner in a mock frame (the announcement's own
// title and body in the notice; the frame's bars are decoration), the words beside it, and the buttons at the end. The
// banner has no type or tone in the contract, so it is drawn in the default one.
export function BannerPreview({ title, body, none }: { title?: string; body?: string; none?: string }) {
  return (
    <div className="adpvf adpvb adk0">
      <div className="adpvt" aria-hidden="true">
        <span className="bm">{"A"}</span>
        <i />
        <i />
        <i className="r" />
      </div>
      {none ? (
        <div className="adpvn none">
          <span>{none}</span>
        </div>
      ) : (
        <div className="adpvn">
          <span className="ic" aria-hidden="true">
            <Glyph name="speak" />
          </span>
          <div>
            <b>{title}</b>
            <span>{body}</span>
          </div>
        </div>
      )}
      <div className="adpvc" aria-hidden="true">
        <i />
        <i />
      </div>
    </div>
  );
}

export function AnnouncementNow({
  preview,
  heading,
  actions,
  facts,
  children,
}: {
  preview?: ReactNode;
  heading: string;
  actions?: ReactNode;
  facts?: readonly (readonly [label: string, value: ReactNode])[];
  children: ReactNode;
}) {
  return (
    <section className="qcard adannnow">
      {preview}
      <div className="adannnt">
        <b>{heading}</b>
        {children}
        {facts && (
          <dl className="adannst">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className="num">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {actions && <div className="adannna">{actions}</div>}
    </section>
  );
}
