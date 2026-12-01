import { readStored, setViewerTimeZone, writeStored } from "@axiom/ui";
import { useSyncExternalStore } from "react";

// How this browser shows the console: the zone times are shown in, how tight tables are and whether the top bar's path
// carries icons. They stay in this browser (localStorage) and change nothing the account has: day buckets of data stay
// UTC, because those formats name their zone themselves.
export const densities = ["comfortable", "compact"] as const;
export type Density = (typeof densities)[number];

export type DisplayPreferences = { timeZone: string; density: Density; pathIcons: boolean };

const keys = {
  timeZone: "axiom.console.timeZone",
  density: "axiom.console.density",
  pathIcons: "axiom.console.pathIcons",
};

// The zones the settings offer besides the system's own: where the site's users are, plus UTC.
export const timeZones = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
] as const;

// "" is the system's zone. A stored zone this browser does not know is dropped, so a hand-edited value cannot break
// every time on the page.
function validZone(zone: string | null): string {
  if (!zone) return "";
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone });
    return zone;
  } catch {
    return "";
  }
}

function read(): DisplayPreferences {
  const density = readStored(keys.density);
  return {
    timeZone: validZone(readStored(keys.timeZone)),
    density: densities.find((choice) => choice === density) ?? "comfortable",
    pathIcons: readStored(keys.pathIcons) !== "off",
  };
}

let current: DisplayPreferences | undefined;
const listeners = new Set<() => void>();

function held(): DisplayPreferences {
  current ??= read();
  return current;
}

// apply writes the choices where the page's styles and formats read them.
function apply({ timeZone, density, pathIcons }: DisplayPreferences) {
  const root = document.documentElement;
  root.dataset.density = density;
  root.dataset.pathIcons = pathIcons ? "on" : "off";
  setViewerTimeZone(timeZone || undefined);
}

// startDisplayPreferences applies the stored choices before the first render.
export function startDisplayPreferences() {
  apply(held());
}

export function chooseDisplay(change: Partial<DisplayPreferences>) {
  current = { ...held(), ...change };
  apply(current);
  writeStored(keys.timeZone, current.timeZone);
  writeStored(keys.density, current.density);
  writeStored(keys.pathIcons, current.pathIcons ? "on" : "off");
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDisplayPreferences(): DisplayPreferences {
  return useSyncExternalStore(subscribe, held, held);
}
