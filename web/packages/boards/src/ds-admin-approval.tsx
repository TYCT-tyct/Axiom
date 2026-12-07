import type { ReactNode } from "react";

// The queue of what waits for a decision and the open proposal beside it (adPg_approvals): the queue is a column of
// cards, each a button that opens its proposal, with a tick in front of the ones that can be approved together.
export function ApprovalSplit({ queue, children }: { queue: ReactNode; children?: ReactNode }) {
  return children ? (
    <div className="adapq">
      {queue}
      {children}
    </div>
  ) : (
    queue
  );
}

export function ApprovalQueue({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="adapl">
      {/* biome-ignore lint/a11y/noRedundantRoles: the board's stylesheet selects the list by its role. */}
      <ul role="list" aria-label={label}>
        {children}
      </ul>
      {hint && <p className="adaph">{hint}</p>}
    </div>
  );
}

export function ApprovalCard({
  tick,
  open,
  picked,
  kind,
  level,
  tone,
  title,
  meta,
  onOpen,
}: {
  tick?: ReactNode;
  open: boolean;
  picked: boolean;
  kind: string;
  level: string;
  tone: "low" | "medium" | "high";
  title: string;
  meta: string;
  onOpen: () => void;
}) {
  return (
    <li className={`adapi${open ? " on" : ""}${picked ? " adsel" : ""}`}>
      {tick ?? <span className="adckp" aria-hidden="true" />}
      <button type="button" className="adapib" aria-pressed={open} onClick={onOpen}>
        <span className="adapit">
          <span className="adapk">{kind}</span>
          <span className={`adrisk${tone === "high" ? " fail" : tone === "medium" ? " warn" : ""}`}>{level}</span>
        </span>
        <b>{title}</b>
        <span className="adapim">{meta}</span>
      </button>
    </li>
  );
}
