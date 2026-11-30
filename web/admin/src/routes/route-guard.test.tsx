// @vitest-environment jsdom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, expect, it, vi } from "vitest";
import { permissionsForPage } from "../nav";
import { renderInDom, signedIn } from "../test-dom";
import { RouteGuard } from "./route-guard";

const session = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock("@axiom/app", (original) => signedIn(original, session.permissions));

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.restoreAllMocks();
});

it("assigns a navigation permission to every protected admin page", async () => {
  const { router } = await import("../router");
  const uncovered = Object.values(router.routesById)
    .filter((route) => route.parentRoute?.id === "/app" && route.options.component && route.path !== "$")
    .map((route) => route.fullPath)
    .filter((path) => path !== "/" && path !== "/me" && !permissionsForPage(path)?.length);
  expect(uncovered).toEqual([]);
});

it.each([
  ["/suppliers/$supplierId", ["suppliers.view"], true],
  ["/suppliers/$supplierId", ["suppliers.manage"], false],
  ["/suppliers/egress-proxies", [], false],
  ["/approvals/$approvalId", [], false],
  ["/users/roles", ["users.view"], false],
  ["/users/roles", ["users.view", "platform_grants.manage"], true],
  ["/subscriptions/plans", ["users.view"], false],
  ["/subscriptions/plans", ["pricing.view"], true],
  ["/settings/agent", ["sites.manage"], false],
  ["/settings/agent", ["operations.manage"], true],
  ["/", [], true],
  ["/me", [], true],
] as const)("guards %s for permissions %j", async (path, permissions, allowed) => {
  session.permissions.splice(0, session.permissions.length, ...permissions);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const title = "Page content";
  const page = vi.fn(() => <h1>{title}</h1>);
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({
    getParentRoute: () => root,
    id: "app",
    component: () => (
      <RouteGuard>
        <Outlet />
      </RouteGuard>
    ),
  });
  const route = createRoute({ getParentRoute: () => shell, path, component: page });
  const router = createRouter({
    routeTree: root.addChildren([shell.addChildren([route])]),
    history: createMemoryHistory({ initialEntries: [path.replace(/\$\w+/, "example-id")] }),
  });
  await router.load();
  const mounted = await renderInDom(<RouterProvider router={router} />);
  unmount = mounted.unmount;
  expect(page.mock.calls.length > 0).toBe(allowed);
  expect(mounted.container.querySelector("h1")?.textContent).toBe(allowed ? title : "state.forbiddenTitle");
});
