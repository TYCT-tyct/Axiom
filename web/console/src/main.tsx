import "./main.css";
import { consoleAuth } from "@axiom/api/auth";
import { AppProviders, preloadFirstPage } from "@axiom/app";
import { TanStackSessionNavigation } from "@axiom/app/tanstack";
import { crossDocuments, prepareArrival } from "@axiom/fx";
import { startApp } from "@axiom/ui";
import { useQueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { startDisplayPreferences } from "./display-preferences";
import { core as en } from "./locales/core-en";
import { core as zh } from "./locales/core-zh";
import { PendingCodesProvider } from "./pending-codes";
import { router } from "./router";

// the router's loaders fill the query cache the providers made (warm.ts)
function Routes() {
  const queryClient = useQueryClient();
  return <RouterProvider router={router} context={{ queryClient }} />;
}

startDisplayPreferences();
crossDocuments();
prepareArrival();
preloadFirstPage(router);
startApp(
  "console",
  { zh, en },
  <AppProviders api={consoleAuth} requiresMfa={false} requiresConsent>
    <TanStackSessionNavigation router={router}>
      <PendingCodesProvider router={router}>
        <Routes />
      </PendingCodesProvider>
    </TanStackSessionNavigation>
  </AppProviders>,
);
