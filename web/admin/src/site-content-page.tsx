import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { DataState, ForbiddenState } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PageBody } from "./parts";
import { accountQuery } from "./queries";
import { PageScope, type Scope, usePageScope } from "./setting-rows";

// Site content belongs to the site of the operator's account, as on the site settings page. Whoever may not see it
// (permission, by default the site's own) is told so. A settings page says how far it reaches (scope) once, in its
// head, for its cards.
export function SiteContentPage({
  title,
  scope,
  actions,
  route,
  permission = "sites.manage",
  children,
}: {
  title: string;
  scope?: Scope;
  actions?: ReactNode;
  route?: string;
  permission?: string;
  children: (siteId: AdminSchemas["SiteId"], currency: string) => ReactNode;
}) {
  const session = useSession();
  const allowed = can(session, permission);
  const account = useQuery({ ...accountQuery(session.account), enabled: allowed });
  const reach = usePageScope(scope ?? "site");
  return (
    // The head's buttons act on the site's content, so they show only to whom the page itself shows.
    <PageBody route={route} title={title} actions={allowed ? actions : undefined} scope={scope ? reach : undefined}>
      {allowed ? (
        <PageScope.Provider value={scope}>
          <DataState query={account}>{(data) => children(data.site_id, data.balance.balance.currency)}</DataState>
        </PageScope.Provider>
      ) : (
        <ForbiddenState />
      )}
    </PageBody>
  );
}
