import { useSyncExternalStore } from "react";

// The models pages are drawn for three boards: the computer (1440), the tablet (820) and the phone (390). The computer's
// layout (a filter column, a contents rail, compare tick boxes) needs 1100px; under 640px is the phone's.
export type Layout = "desk" | "tablet" | "phone";

const desk = "(min-width: 1100px)";
const tablet = "(min-width: 640px)";

function subscribe(listener: () => void) {
  const queries = [matchMedia(desk), matchMedia(tablet)];
  for (const query of queries) query.addEventListener("change", listener);
  return () => {
    for (const query of queries) query.removeEventListener("change", listener);
  };
}

const current = (): Layout => (matchMedia(desk).matches ? "desk" : matchMedia(tablet).matches ? "tablet" : "phone");

export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, current, () => "desk");
}
