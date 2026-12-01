import { useSession } from "@axiom/app";

// useConsoleHref is where the user console is (adA_toconsole): it has a host of its own, which the admin session
// tells every signed-in admin of the site (the site's enabled HTTPS console domain, not one read from the request).
// Without that domain, or on a node older than the field, there is no address to open and the menu shows none.
export function useConsoleHref() {
  const { console_url } = useSession();
  return console_url ? `${console_url}/` : undefined;
}
