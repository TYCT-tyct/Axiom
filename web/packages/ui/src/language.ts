import i18n from "i18next";
import { chooseLanguage, keepLanguage, type Language, languageNames, languages, loadLanguage } from "./i18n";
import { readStored, writeStored } from "./storage";

// How long a language change can be undone from the toast (topbar board: 底部有 5 秒的「撤销」).
export const undoMs = 5000;

// What a search in the language list matches besides the names it shows: codes and the names people type for it.
const searchWords: Record<Language, string> = {
  zh: "zh zh-cn cn chinese simplified mandarin 中文 简体 简体中文 汉语 普通话",
  en: "en en-us us english 英语 英文",
};

const recentKey = "axiom.languages.recent";

export type LanguageChoices = { suggested: Language[]; rest: Language[] };

// languageChoices is the language list as the board orders it: the suggestions (the page's language, the browser's,
// the ones used before) and then every other language; a search keeps, in that order, the languages whose own name,
// name in the page's language (named) or code matches.
export function languageChoices(
  query: string,
  current: Language,
  browser: Language | undefined,
  recent: readonly Language[],
  named: (language: Language) => string,
): LanguageChoices {
  const q = query.trim().toLowerCase();
  const hit = (language: Language) =>
    !q || [languageNames[language], named(language), searchWords[language]].join(" ").toLowerCase().includes(q);
  const suggested = [current, ...(browser ? [browser] : []), ...recent].filter(
    (language, i, all) => all.indexOf(language) === i,
  );
  const rest = languages.filter((language) => !suggested.includes(language));
  return { suggested: suggested.filter(hit), rest: rest.filter(hit) };
}

// The browser's own first language the page offers, if any.
export function browserLanguage(preferred: readonly string[] = navigator.languages): Language | undefined {
  for (const tag of preferred) {
    const found = languages.find((language) => language === tag.toLowerCase().split("-")[0]);
    if (found) return found;
  }
  return undefined;
}

export function recentLanguages(): Language[] {
  const stored = (readStored(recentKey) ?? "").split(",");
  return languages.filter((language) => stored.includes(language));
}

// The last change, which the toast offers to undo, and who listens for it.
type LanguageChange = { from: Language; to: Language; at: number };
let last: LanguageChange | null = null;
const listeners = new Set<() => void>();
export const lastLanguageChange = () => last;
export function subscribeLanguageChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let rewriting: Promise<unknown> = Promise.resolve();
// The language the person chose last: a choice whose words arrive after another was made is dropped.
let target: Language | undefined;

// switchLanguage changes the page's language as the person asked, rewriting the page in reading order (rewrite.ts,
// loaded the first time). The change is remembered for the undo toast, and the language left joins the suggestions.
// The choice is kept before anything loads, so a reload on a failed load (i18n.ts) opens the page in it. A language
// whose words are not in the page yet (startLazyApp) is loaded first, and only the last choice goes on; the toast and
// its undo time start once the page is in the new language.
export function switchLanguage(to: Language, from: Language, now?: number) {
  target = to;
  keepLanguage(to);
  if (to === from) return;
  const announce = () => {
    writeStored(
      recentKey,
      [from, ...recentLanguages().filter((language) => language !== from && language !== to)].join(","),
    );
    last = { from, to, at: now ?? Date.now() };
    for (const listener of listeners) listener();
  };
  loadLanguage(to).then(
    () => {
      if (target === to) change(to, announce);
    },
    () => undefined, // the page stays in the language it is in
  );
}

// undoLanguage goes back to the language before the last change, while the toast still offers it; the way back is not
// itself offered to undo.
export function undoLanguage(now = Date.now()) {
  if (!last || now - last.at >= undoMs) return false;
  const { from } = last;
  last = null;
  target = from;
  for (const listener of listeners) listener();
  change(from);
  return true;
}

function change(to: Language, done: () => void = () => undefined) {
  const go = () =>
    chooseLanguage(to).then(() => {
      if (target === to) done();
    });
  // one rewrite at a time; one that fails has changed the language all the same, or changes it now
  rewriting = rewriting
    .then(() =>
      import("./rewrite").then(
        ({ rewrite }) => rewrite(go),
        () => go(),
      ),
    )
    .catch(() => {
      if (i18n.language !== to) go();
    });
}
