// What the search panel lists for a query (topbar design 「搜索」): with nothing typed, the first five models and the
// first four pages and two docs; typed, the models whose name, ID or maker holds it (eight at most) and every page and
// doc that holds it. The models come in the order the panel lists them.
export type SearchModel = { id: string; name: string; author: string; price?: string };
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
    models: models.filter((m) => holds(m.name, m.id, m.author)).slice(0, q ? 8 : 5),
    pages: pages.filter((p) => holds(p.label)).slice(0, q ? undefined : 4),
    docs: docs.filter((d) => holds(d.label, d.note)).slice(0, q ? undefined : 2),
  };
}
