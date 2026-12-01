import { readStored, writeStored } from "./storage";

export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];
export type Scheme = "light" | "dark";

// web/theme.js reads the same key to apply the saved choice before the first paint.
const themeKey = "axiom.theme";

// The theme is one value for the whole page, so every switch that shows it agrees: the console has one in the sidebar
// and one in the drawer, the website one in the header and one in the footer.
let current: Theme | undefined;
const listeners = new Set<() => void>();

export function currentTheme(): Theme {
  if (current === undefined) {
    const stored = readStored(themeKey);
    current = themes.find((theme) => theme === stored) ?? "system";
  }
  return current;
}

export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// chooseTheme sets the page's colour scheme and keeps the choice: data-theme forces one, its absence follows the system
// (css/base.css). It changes at once; switchTheme is the same change carried by the tide.
export function chooseTheme(theme: Theme) {
  current = theme;
  if (theme === "system") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }
  writeStored(themeKey, theme);
  for (const listener of listeners) {
    listener();
  }
}

const darkQuery = () => matchMedia("(prefers-color-scheme: dark)");
export const systemScheme = (): Scheme => (darkQuery().matches ? "dark" : "light");

// The look a theme shows while the system shows `system`.
export const schemeOf = (theme: Theme, system: Scheme): Scheme => (theme === "system" ? system : theme);

// A press of the bar's theme icon turns the page to the other look; landing on the system's own look makes the page
// follow the system again rather than pin it (the topbar board: 点回和系统一样的那种，就重新跟随系统).
export function toggledTheme(shown: Scheme, system: Scheme): Theme {
  const to: Scheme = shown === "dark" ? "light" : "dark";
  return to === system ? "system" : to;
}

// The tide's two speeds: a press is answered in half a second; the system turning at dusk rises slower.
const tideMs = { press: 520, system: 1200 } as const;

// switchTheme changes the theme as the person asked, the new look rising or draining over the page (tide.ts). The tide
// is loaded the first time it is needed; until it is there, or where the browser cannot draw it, the page changes at once.
export function switchTheme(theme: Theme) {
  const system = systemScheme();
  const to = schemeOf(theme, system);
  if (to === schemeOf(currentTheme(), system)) {
    chooseTheme(theme);
    return;
  }
  void import("./tide").then(
    ({ tide }) => tide(to, () => chooseTheme(theme), tideMs.press),
    () => chooseTheme(theme),
  );
}

// followSystem lets the page follow the system's turn by the slow tide while the theme is "system". The styles would
// turn at once with the media query, so the look the page had is held (data-theme) until the tide has its picture of
// it. Called by each app's shell; once is enough.
let following = false;
export function followSystem() {
  if (following) return;
  following = true;
  darkQuery().addEventListener("change", (event) => {
    if (currentTheme() !== "system") return;
    const root = document.documentElement;
    root.dataset.theme = event.matches ? "light" : "dark";
    const settle = () => {
      if (currentTheme() === "system") delete root.dataset.theme;
    };
    void import("./tide").then(({ tide }) => tide(event.matches ? "dark" : "light", settle, tideMs.system), settle);
  });
}
