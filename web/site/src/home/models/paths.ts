// Where the models pages live. A model's page is its public ID under /models, which always has two parts, so the
// models pages' own one-part paths (/models/compare and the rest) never meet a model.
export const listPath = "/models";
export const modelPath = (id: string) => `${listPath}/${id.split("/").map(encodeURIComponent).join("/")}`;

export type Route = { page: "list" } | { page: "model"; id: string } | { page: "other"; name: string };

// routeOf reads the path after /models: nothing is the list, two parts a model.
export function routeOf(pathname: string): Route {
  const parts = pathname
    .replace(/^\/models\/?/, "")
    .split("/")
    .filter((part) => part !== "")
    .map(decodeURIComponent);
  if (parts.length === 0) return { page: "list" };
  if (parts.length === 2) return { page: "model", id: parts.join("/") };
  return { page: "other", name: parts.join("/") };
}

// The page a model's 返回 goes back to: the models page the visitor came from (the list with its filters, a ranking,
// compare), when the visitor came from one of this site's models pages; the list otherwise.
export function backTarget(referrer: string, origin: string): { href: string; from: string } {
  try {
    const url = new URL(referrer);
    const route = url.origin === origin && url.pathname.startsWith(listPath) ? routeOf(url.pathname) : undefined;
    if (route?.page === "list") return { href: `${url.pathname}${url.search}`, from: "list" };
    if (route?.page === "other") return { href: `${url.pathname}${url.search}`, from: route.name };
  } catch {
    // no referrer, or not an address: the list
  }
  return { href: listPath, from: "list" };
}
