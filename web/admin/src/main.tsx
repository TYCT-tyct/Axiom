import "./main.css";
import { adminAuth } from "@axiom/api/auth";
import { AppProviders, preloadFirstPage } from "@axiom/app";
import { TanStackSessionNavigation } from "@axiom/app/tanstack";
import { startLazyApp } from "@axiom/ui";
import { RouterProvider } from "@tanstack/react-router";
import { router } from "./router";
import { Toasts } from "./toasts";

preloadFirstPage(router);
startLazyApp(
  "admin",
  {
    zh: () => import("./locales/zh").then(({ initial }) => initial),
    en: () => import("./locales/en").then(({ initial }) => initial),
  },
  <AppProviders api={adminAuth} requiresMfa>
    <TanStackSessionNavigation router={router}>
      <RouterProvider router={router} />
      <Toasts />
    </TanStackSessionNavigation>
  </AppProviders>,
);
