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
  await startLazyI18n(ns, sources);
  render(app);
}
