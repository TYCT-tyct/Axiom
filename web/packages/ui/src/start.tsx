import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { type MessageSources, type Messages, startI18n, startLazyI18n } from "./i18n";

function render(app: ReactNode) {
  const root = document.getElementById("root");
  if (!root) {
    throw new Error("index.html has no #root element");
  }
  createRoot(root).render(<StrictMode>{app}</StrictMode>);
}

// startApp is every app's entry: apply the chosen language before the first render, then render the app. The chosen
// theme is already applied, by web/theme.js.
export function startApp<T extends object>(ns: string, messages: { zh: T; en: Messages<T> }, app: ReactNode) {
  startI18n(ns, messages);
  render(app);
}

// startLazyApp is startApp for the apps whose first screen carries only the language in use. It asks for that
// language's messages as it is called, so the entry calls it right after asking for the first page's code and the two
// load together.
export async function startLazyApp<T extends object>(ns: string, sources: MessageSources<T>, app: ReactNode) {
  try {
    await startLazyI18n(ns, sources);
  } catch {
    render(<Unloaded />);
    return;
  }
  render(app);
}

// What the page says when no language's words could be loaded, even after the reload: it has no words of its own to say
// it with, so it says it in both languages, and offers to try again.
const unloaded = {
  zh: "页面没能加载完，请检查网络后重试。",
  en: "The page did not finish loading. Check your connection and try again.",
  retry: "重试 · Try again",
};

function Unloaded() {
  return (
    <main>
      <p lang="zh-CN">{unloaded.zh}</p>
      <p lang="en">{unloaded.en}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {unloaded.retry}
      </button>
    </main>
  );
}
