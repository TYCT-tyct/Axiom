type SiteLinks = { docs_url?: string; status_url?: string; contact_url?: string };

// The help menu's entries by the shell's holes (packages/boards/manifest/shell.ts): where each leads, and whether it is
// left out. The site sets the addresses; where it sets no docs, the docs are the site's own /docs page, which is on the
// site's origin, not the console's router. The status and contact entries have no default, so they are hidden rather
// than drawn without an answer.
export function helpLinkValues(site: SiteLinks | undefined, origin: string) {
  return {
    to_docs: site?.docs_url ?? `${origin}/docs`,
    hide_docs: false,
    to_status: site?.status_url ?? "",
    hide_status: !site?.status_url,
    to_contact: site?.contact_url ?? "",
    hide_contact: !site?.contact_url,
  };
}

const absolute = /^(https?:|mailto:)/;

// How an entry opens: an address outside the console opens in a new tab, except a mail address, which opens the mail
// program. The router handles the console's own pages.
export function externalLink(href: string | undefined) {
  if (!href || !absolute.test(href)) return undefined;
  return href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" };
}
