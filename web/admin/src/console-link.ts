import { can, useSession } from "@axiom/app";
import { useQuery } from "@tanstack/react-query";
import { accountQuery, siteSignInQuery } from "./queries";

// useConsoleHref is where the user console is (adA_toconsole): it has a host of its own, which the admin knows only
// from the site's sign-in settings, the console domain third-party sign-in returns to (readable with sites.manage).
// Without that domain, or for an operator who may not read it, there is no address to open and the menu shows none.
export function useConsoleHref() {
  const session = useSession();
  const allowed = can(session, "sites.manage");
  const account = useQuery({ ...accountQuery(session.account), enabled: allowed });
  const siteId = account.data?.site_id;
  const signIn = useQuery({ ...siteSignInQuery(siteId as NonNullable<typeof siteId>), enabled: siteId !== undefined });
  const domain = signIn.data?.login_domain;
  return domain ? `https://${domain}/` : undefined;
}
