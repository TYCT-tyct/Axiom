import type { ReactNode } from "react";

// The models pages by their path, each loaded on demand so the home page carries none of them.
const pages: Record<string, () => Promise<ReactNode>> = {
  "/models/lines": async () => {
    const { Lines } = await import("./lines");
    return <Lines />;
  },
  "/models/discover": async () => {
    const { Discover } = await import("./discover");
    return <Discover />;
  },
  "/models/compare": async () => {
    const { Compare } = await import("./compare");
    return <Compare />;
  },
  "/rankings/models": async () => {
    const { Rankings } = await import("./rankings");
    return <Rankings />;
  },
  "/rankings/speed": async () => {
    const { Speed } = await import("./speed");
    return <Speed />;
  },
  "/rankings/evals": async () => {
    const { Evals } = await import("./evals");
    return <Evals />;
  },
};

export const modelPage = (path: string) => pages[path.replace(/\/+$/, "")];
