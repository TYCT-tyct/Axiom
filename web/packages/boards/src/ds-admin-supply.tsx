import { Glyph, type GlyphName } from "@axiom/ui";
import type { ReactNode } from "react";

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="adg adg11">{children}</div>;
}

// The relay group stays with the name when the phone hides the group column.
export function PhoneGroupName({ children }: { children: string }) {
  return (
    <span className="adponly">
      <br />
      {children}
    </span>
  );
}

export function SectionHeading({ children }: { children: ReactNode }) {
  return <h2 className="adsh">{children}</h2>;
}

export function PluginCardFrame({
  title,
  icon,
  description,
  status,
  settings,
  children,
}: {
  title: string;
  icon: GlyphName;
  description: string;
  status: ReactNode;
  settings: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="qcard adplug" aria-label={title}>
      <div className="qch">
        <div className="adplh">
          <span className="adpli">
            <Glyph name={icon} />
          </span>
          <div>
            <h2>{title}</h2>
            <p>{description}</p>
          </div>
        </div>
        {status}
      </div>
      {children}
      <div className="adplf">{settings}</div>
    </section>
  );
}

export function HourlyMetric({
  title,
  value,
  label,
  children,
}: {
  title: string;
  value: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="adplm">
      <div>
        <span>{title}</span>
        <b className="qbig num">{value}</b>
      </div>
      <div role="img" aria-label={label} className="adplx">
        {children}
      </div>
    </div>
  );
}

export function SegmentToolbar({ count, children }: { count: string; children: ReactNode }) {
  return (
    <div className="adtool">
      {children}
      <span className="adcnt num">{count}</span>
    </div>
  );
}

export function LineList({ lines }: { lines: readonly { codename: string; name: string; detail: string }[] }) {
  return (
    <ul className="adlist flat">
      {lines.map((line) => (
        <li className="adli" key={line.codename}>
          <span className="adln">{line.codename}</span>
          <span className="adlit">
            <b>{line.name}</b>
            <span>{line.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AdminEmpty({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="stb adstb">
      <h2>{title}</h2>
      <p>{description}</p>
      {action && <div className="stba">{action}</div>}
    </div>
  );
}
