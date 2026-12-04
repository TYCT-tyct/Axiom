// Where the models pages live. A model's page is its public ID under /models, which always has two parts, so the
// models pages' own one-part paths (/models/compare and the rest, model-pages/routes.tsx) never meet a model.
export const listPath = "/models";
export const modelPath = (id: string) => `${listPath}/${id.split("/").map(encodeURIComponent).join("/")}`;

export type Route = { page: "list" } | { page: "model"; id: string };

// routeOf reads the path after /models: two parts are a model, anything else the list.
export function routeOf(pathname: string): Route {
  const parts = pathname
    .replace(/^\/models\/?/, "")
    .split("/")
    .filter((part) => part !== "")
    .map(decodeURIComponent);
  return parts.length === 2 ? { page: "model", id: parts.join("/") } : { page: "list" };
}

// The pages that link to a model with ?from= (model-pages/page.tsx modelHref), and where 返回 takes the visitor back.
const fromPaths = {
  lines: "/models/lines",
  discover: "/models/discover",
  compare: "/models/compare",
  rank: "/rankings/models",
  speed: "/rankings/speed",
  evals: "/rankings/evals",
} as const;
export type From = keyof typeof fromPaths | "list";

// backTarget is where a model's 返回 goes and what it is called: the page named by ?from=, or the list. When the page
// before in this tab is that same page, going back to it keeps its filters and its scroll (`history`).
export function backTarget(search: string, referrer: string, origin: string) {
  const asked = new URLSearchParams(search).get("from") ?? "";
  const from: From = asked in fromPaths ? (asked as keyof typeof fromPaths) : "list";
  const href = from === "list" ? listPath : fromPaths[from];
  let history = false;
  try {
    const before = new URL(referrer);
    history = before.origin === origin && before.pathname.replace(/\/+$/, "") === href;
  } catch {
    // no page before, or not an address: the link goes there afresh
  }
  return { from, href, history };
}
