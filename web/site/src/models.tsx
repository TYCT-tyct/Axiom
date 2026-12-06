import { arrivedWhole } from "@axiom/fx";
import { useEffect } from "react";
import { ModelDetail } from "./home/models/model-detail";
import { ModelList } from "./home/models/model-list";
import { routeOf } from "./home/models/paths";
import { SiteShell } from "./home/models-frame";

// The models pages under /models: the list, and a model's page at its public ID (/models/<author>/<name>). Each is a
// document of its own; a one-part path that is not a model's falls back to the list.
export function Models() {
  const route = routeOf(window.location.pathname);
  // drawn, the page is whole: the page left for it cross-fades into it now (crossing.ts)
  useEffect(() => arrivedWhole(), []);
  return (
    <SiteShell footer={false} wide={route.page !== "model"}>
      {route.page === "model" ? <ModelDetail id={route.id} /> : <ModelList />}
    </SiteShell>
  );
}
