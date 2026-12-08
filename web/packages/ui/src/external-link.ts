const absolute = /^(https?:|mailto:)/;

// How a link the site's settings give opens: an address outside the app opens in a new tab, except a mail address,
// which opens the mail program. Anything else (the app's own pages, a scheme the settings never accept) gets nothing.
export function externalLink(href: string | undefined) {
  if (!href || !absolute.test(href)) return undefined;
  return href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" };
}
