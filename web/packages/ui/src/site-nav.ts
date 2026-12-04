// The website's model and ranking pages as every bar lists them (topbar design, 2026-12-03): 模型 ▾ and 排行榜 ▾ open
// one menu each, the same on the website's pages, the home page's bar and island, and the console's bar, then 文档.
export type NavGroup = "models" | "rankings";
export type NavPage = "models" | "lines" | "discover" | "compare" | "rankings" | "speed" | "evals";

export const navGroups: Record<NavGroup, readonly NavPage[]> = {
  models: ["models", "lines", "discover", "compare"],
  rankings: ["rankings", "speed", "evals"],
};

export const navPath: Record<NavPage | "docs", string> = {
  models: "/models",
  lines: "/models/lines",
  discover: "/models/discover",
  compare: "/models/compare",
  rankings: "/rankings/models",
  speed: "/rankings/speed",
  evals: "/rankings/evals",
  docs: "/docs",
};

// The counts the models menu shows beside its rows: every model, every line, the models picked for comparing. One
// not known yet is left out, and so is a comparison of none.
export type NavCounts = { models?: number; lines?: number; compare?: number };

// Where a path is: its group, which the bar marks, and the page the menu marks. A model's own page is in the models
// group without being one of its rows.
export type NavPlace = { group?: NavGroup | "docs"; page?: NavPage };

export function navPlace(pathname: string): NavPlace {
  const path = pathname.replace(/\/+$/, "") || "/";
  const page = (Object.keys(navPath) as (NavPage | "docs")[]).find((key) => navPath[key] === path);
  if (page === "docs" || path.startsWith("/docs/")) return { group: "docs" };
  if (page) return { group: navGroups.models.includes(page) ? "models" : "rankings", page };
  if (path.startsWith("/models/")) return { group: "models" };
  if (path.startsWith("/rankings/")) return { group: "rankings" };
  return {};
}
