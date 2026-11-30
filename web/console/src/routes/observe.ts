import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import { app } from "./shell";

// The observability page: the board's destinations, whose function is not built yet (#816). It reads nothing, so it
// has no loader.
export const observeRoutes = [
  createRoute({
    getParentRoute: () => app,
    path: "/observability",
    component: lazyRouteComponent(() => import("../pages/observe")),
  }),
] as const;
