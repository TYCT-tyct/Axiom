import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import { app } from "./shell";

// The plugins page: the board's cards, whose function is not built yet (#816). It reads nothing, so it has no loader.
export const pluginsRoutes = [
  createRoute({
    getParentRoute: () => app,
    path: "/plugins",
    component: lazyRouteComponent(() => import("../pages/plugins")),
  }),
] as const;
