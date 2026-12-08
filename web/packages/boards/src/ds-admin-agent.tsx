import type { ReactNode } from "react";

// Whether the operations agent can act (adPg_s_agent's status): a dot, a line saying so and when it last asked, and the
// button that stops it. `on` lights the dot; a stopped agent's card is dimmed.
export function AgentBanner({
  on,
  title,
  actions,
  children,
}: {
  on: boolean;
  title: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={on ? "qcard adcard adagent" : "qcard adcard adagent off"}>
      <div className="adag">
        <span className={on ? "adagi on" : "adagi"} aria-hidden="true">
          <i />
        </span>
        <div>
          <h2>{title}</h2>
          <p>{children}</p>
        </div>
        {actions}
      </div>
    </section>
  );
}
