import i18next, { type Resource } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en";
import zh from "./locales/zh";
import { readStored, writeStored } from "./storage";

export const languages = ["zh", "en"] as const;
export type Language = (typeof languages)[number];

// The tag each language goes by in <html lang> and Intl: Simplified Chinese as used in mainland China, US English.
export const locales: Record<Language, string> = { zh: "zh-CN", en: "en-US" };

// Each language is offered under its own name, which is not translated.
export const languageNames: Record<Language, string> = { zh: "简体中文", en: "English" };

const languageKey = "axiom.language";

// A Chinese-reading browser gets Chinese, any other that lists English gets English, and the rest Chinese, the
// product's first language (docs/frontend.md「基线」). A choice the user made wins over all of it.
export function initialLanguage(stored: string | null, preferred: readonly string[]): Language {
  const chosen = languages.find((language) => language === stored);
  if (chosen) {
    return chosen;
  }
  for (const tag of preferred) {
    const primary = tag.toLowerCase().split("-")[0];
    const match = languages.find((language) => language === primary);
    if (match) {
      return match;
    }
  }
  return "zh";
}

// The shared messages' type, which each app declares as its namespace "common" (i18next.d.ts).
export type CommonMessages = typeof zh;

// A namespace's messages: the Chinese ones are the source, and the English ones must have exactly the same keys.
export type Messages<T> = { [K in keyof T]: T[K] extends string ? string : Messages<T[K]> };

// Both languages' messages are in the page: for the website, whose first screen is not the console's, and for tests.
// startI18n starts translation with the shared messages (namespace "common") and the app's own (namespace ns), which is
// the default namespace in the app's code. Every visible string comes from these files.
export function startI18n<T extends object>(ns: string, messages: { zh: T; en: Messages<T> }) {
  const language = beginI18n(ns, {
    zh: { common: zh, [ns]: messages.zh },
    en: { common: en, [ns]: messages.en },
  });
  document.documentElement.lang = locales[language];
}

type Load<T> = () => Promise<T>;

// The app's own messages by language, each a module of its own that is loaded when the language is needed.
export type MessageSources<T> = { zh: Load<T>; en: Load<Messages<T>> };

const commonSources: Record<Language, Load<object>> = {
  zh: () => import("./locales/zh").then((loaded) => loaded.default),
  en: () => import("./locales/en").then((loaded) => loaded.default),
};

let loadWords: ((language: Language) => Promise<void>) | undefined;

// startLazyI18n is startI18n for an app whose first screen carries only the language in use (docs/frontend.md「前端性能指标」):
// translation starts at once, empty, so a page's words that arrive before the rest find it started, and resolves once
// the words of the first language are in. The other language is loaded by chooseLanguage when it is chosen.
export async function startLazyI18n<T extends object>(ns: string, sources: MessageSources<T>) {
  const language = beginI18n(ns, {});
  loadWords = async (wanted) => {
    const [common, own] = await Promise.all([commonSources[wanted](), sources[wanted]()]);
    i18next.addResourceBundle(wanted, "common", common, true);
    i18next.addResourceBundle(wanted, ns, own, true);
  };
  await loadLanguage(language);
  document.documentElement.lang = locales[language];
}

function beginI18n(ns: string, resources: Resource) {
  const language = initialLanguage(readStored(languageKey), navigator.languages);
  i18next.use(initReactI18next).init({
    lng: language,
    fallbackLng: false,
    resources,
    ns: ["common", ns],
    defaultNS: ns,
    interpolation: { escapeValue: false }, // React escapes
    initAsync: false,
  });
  return language;
}

const reloadKey = "axiom.language-reload";

function forgetReload() {
  try {
    sessionStorage.removeItem(reloadKey);
  } catch {
    // nothing was remembered
  }
}

function mayReload() {
  try {
    if (sessionStorage.getItem(reloadKey)) return false;
    sessionStorage.setItem(reloadKey, "1");
    return true;
  } catch {
    return false;
  }
}

// A language that cannot be loaded means the server no longer has the page's files, so the page is older than the
// deployment. It reloads once, as the router does for a page's chunk: the new page opens in the language chosen, which
// is already stored. Where the tab cannot remember that it reloaded, or already did, the failure is reported instead. A
// load that succeeds forgets the reload, so the next deployment may reload this tab once more.
async function reloadOnce(load: () => Promise<void> | undefined) {
  try {
    await load();
    forgetReload();
  } catch (error) {
    if (!mayReload()) throw error;
    window.location.reload();
    await new Promise(() => undefined);
  }
}

// Whether a language's words are in the page, so switching to it needs nothing loaded.
export const hasLanguage = (language: Language) => i18next.hasResourceBundle(language, "common");

// loadLanguage brings a language's words into the page if they are not there yet.
export async function loadLanguage(language: Language) {
  if (!hasLanguage(language)) await reloadOnce(() => loadWords?.(language));
}

// keepLanguage remembers the language chosen, which the page opens in next time, a reload included.
export const keepLanguage = (language: Language) => writeStored(languageKey, language);

let wanted: Language | undefined;

// chooseLanguage keeps the choice, loads the language's words if they are not in the page, and then switches. Of two
// choices made before the first has loaded, the later one wins.
export async function chooseLanguage(language: Language) {
  keepLanguage(language);
  wanted = language;
  await loadLanguage(language);
  if (wanted === language) {
    document.documentElement.lang = locales[language];
    await i18next.changeLanguage(language);
  }
}
