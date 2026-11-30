import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import { managementKeysQuery } from "../queries";
import { askingWith } from "../warm";
import { app } from "./shell";

// The management keys page: the keys a script uses to make and manage call keys.
export const managementKeysRoutes = [
  createRoute({
    getParentRoute: () => app,
    path: "/management-keys",
    loader: askingWith("api_keys.view", managementKeysQuery),
    component: lazyRouteComponent(() => import("../pages/management-keys")),
  }),
] as const;
