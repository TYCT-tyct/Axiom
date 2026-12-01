// The account menu's states (topbar board): its main list, or the language list it turns into in place, with the
// search typed there and the highlighted row; null is closed. Escape steps back one level: from the languages to the
// main list, from there out of the menu.
export type MenuState = { view: "main" | "languages"; query: string; at: number } | null;

export type MenuEvent =
  | { type: "open" }
  | { type: "languages" }
  | { type: "back" }
  | { type: "escape" }
  | { type: "query"; query: string }
  | { type: "move"; by: number; count: number }
  | { type: "picked" }
  | { type: "close" };

type Step<K extends MenuEvent["type"]> = (state: MenuState, event: Extract<MenuEvent, { type: K }>) => MenuState;

const main = { view: "main", query: "", at: 0 } as const;
const closed = () => null;

// What each event does; an event that needs an open menu leaves a closed one closed.
const steps: { [K in MenuEvent["type"]]: Step<K> } = {
  open: () => main,
  close: closed,
  picked: closed,
  escape: (state) => (state?.view === "languages" ? main : null),
  back: (state) => state && main,
  languages: (state) => state && { view: "languages", query: "", at: 0 },
  query: (state, { query }) => state && { ...state, query, at: 0 },
  move: (state, { by, count }) => state && { ...state, at: Math.max(0, Math.min(count - 1, state.at + by)) },
};

export const menuStep = (state: MenuState, event: MenuEvent): MenuState =>
  (steps[event.type] as Step<MenuEvent["type"]>)(state, event);
