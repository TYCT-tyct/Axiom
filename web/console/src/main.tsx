import "./main.css";
import { consoleAuth } from "@axiom/api/auth";
import { AppProviders, preloadFirstPage } from "@axiom/app";
import { TanStackSessionNavigation } from "@axiom/app/tanstack";
import { crossDocuments, prepareArrival } from "@axiom/fx";
import { startLazyApp } from "@axiom/ui";
import { useQueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { startDisplayPreferences } from "./display-preferences";
import { PendingCodesProvider } from "./pending-codes";
import { router } from "./router";
import { preloadShell } from "./shell-board";

// the router's loaders fill the query cache the providers made (warm.ts)
function Routes() {
  const queryClient = useQueryClient();
  return <RouterProvider router={router} context={{ queryClient }} />;
}

startDisplayPreferences();
crossDocuments();
prepareArrival();
preloadFirstPage(router);
preloadShell();
startLazyApp(
  "console",
  {
    zh: () => import("./locales/core-zh").then(({ core }) => core),
    en: () => import("./locales/core-en").then(({ core }) => core),
  },
  <AppProviders api={consoleAuth} requiresMfa={false} requiresConsent>
    <TanStackSessionNavigation router={router}>
      <PendingCodesProvider router={router}>
        <Routes />
      </PendingCodesProvider>
    </TanStackSessionNavigation>
  </AppProviders>,
);
