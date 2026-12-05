import i18next from "i18next";

type Bundles = { zh: object; en: object };

// The words that more than one page shares and that the first screen does not need: each is a top-level key of the
// admin's catalog, kept out of the initial one and loaded by the routes of the pages that use it. The test beside this
// file reads every page's imports, so a page that uses a group its route does not name fails there.
const groups = {
  approvals: () => import("./approvals"),
  models: () => import("./models"),
  pricing: () => import("./pricing"),
};
export type WordGroup = keyof typeof groups;

// Register both languages before returning the page, including for a later language switch. A page's words are either
// deep-merged into the admin's one catalog (messages, and the named groups), or kept in namespaces of their own
// (namespaces), which the types then know apart: the operations pages' words are the latter, so their keys do not
// weigh on every page's t().
export async function loadTranslatedPage<
  T extends { default?: unknown; messages?: Bundles; namespaces?: Record<string, Bundles> },
>(page: Promise<T>, words: readonly WordGroup[] = []): Promise<T> {
  const [loaded, more] = await Promise.all([
    page,
    Promise.all(words.map(async (group) => (await groups[group]()).default)),
  ]);
  for (const language of ["zh", "en"] as const) {
    for (const bundles of [loaded.messages, ...more]) {
      if (bundles) {
        i18next.addResourceBundle(language, "admin", bundles[language], true);
      }
    }
    for (const [namespace, bundles] of Object.entries(loaded.namespaces ?? {})) {
      i18next.addResourceBundle(language, namespace, bundles[language], true);
    }
  }
  return loaded;
}
