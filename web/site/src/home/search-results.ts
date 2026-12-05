// What the search panel lists for a query (topbar design 「搜索」): with nothing typed, the five models used most this
// week and the first four pages and two docs; typed, the models whose name, ID or maker holds it (eight at most) and
// every page and doc that holds it. The models come in the order the panel lists them (byWeek). week is the model's
// tokens this week (listModelStats), absent when it has no figure: such a model is found by a query but never ranked.
export type SearchModel = { id: string; name: string; author: string; price?: string; week?: number };
export type SearchEntry = { key: string; label: string; note?: string };

export function searchResults(
  query: string,
  models: readonly SearchModel[],
  pages: readonly SearchEntry[],
  docs: readonly SearchEntry[],
) {
  const q = query.trim().toLowerCase();
  const holds = (...texts: (string | undefined)[]) => !q || texts.some((text) => text?.toLowerCase().includes(q));
  return {
    models: q
      ? models.filter((m) => holds(m.name, m.id, m.author)).slice(0, 8)
      : models.filter((m) => m.week !== undefined).slice(0, 5),
    pages: pages.filter((p) => holds(p.label)).slice(0, q ? undefined : 4),
    docs: docs.filter((d) => holds(d.label, d.note)).slice(0, q ? undefined : 2),
  };
}

// byWeek orders the models as the panel lists them: the week's most used first, then those without a figure; ties by name.
export function byWeek(models: readonly SearchModel[]): SearchModel[] {
  return [...models].sort((a, b) => (b.week ?? -1) - (a.week ?? -1) || a.name.localeCompare(b.name));
}

export type Load = "pending" | "failed" | "ready";

// What the models' group says while it cannot list them: the models are needed for any query, the week's figures only
// for the list with nothing typed (typed, they only order the models). Unknown is never shown as no models.
export function modelsNote(query: string, models: Load, week: Load): "loading" | "failed" | undefined {
  const needed = query.trim() ? models : models === "ready" ? week : models;
  return needed === "pending" ? "loading" : needed === "failed" ? "failed" : undefined;
}
