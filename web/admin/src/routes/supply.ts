import { redirect } from "@tanstack/react-router";
import { loadTranslatedPage } from "../locales/load-page";
import { modelStatus } from "../models/catalog";
import { tabOf } from "../tab-of";
import { movedPage, shellPage, text } from "./shell";

// 上游与模型: the upstreams, models, routing, pricing and plugins.
export const supplyRoutes = [
  shellPage(
    "/suppliers",
    () => loadTranslatedPage(import("../pages/suppliers"), ["models"]),
    (search) => ({
      tab: tabOf(search.tab, ["inbox", "keys", "models"] as const),
      credential: text(search.credential),
    }),
    // 按模型 is the first tab of 路由 now; an address that still asks for it for 上游 lands there.
    (search) => {
      if (search.tab === "models") throw redirect({ to: "/routing", replace: true });
    },
  ),
  shellPage("/suppliers/egress-proxies", () => loadTranslatedPage(import("../egress/page"))),
  shellPage(
    "/suppliers/$supplierId",
    () => loadTranslatedPage(import("../pages/supplier"), ["models"]),
    (search) => ({
      tab: tabOf(search.tab, ["models", "keys", "sync", "settings"] as const),
      endpoint: text(search.endpoint),
      credential: text(search.credential),
    }),
  ),
  // The queue of unmapped names became 上游's 待处理.
  movedPage("/mappings", () => ({ to: "/suppliers", search: { tab: "inbox" } })),
  shellPage(
    "/models",
    () => loadTranslatedPage(import("../pages/models"), ["models"]),
    (search) => ({
      tab: tabOf(search.tab, ["authors"] as const),
      status: modelStatus(search.status),
      author: text(search.author),
      q: text(search.q),
      model: text(search.model),
    }),
  ),
  shellPage(
    "/routing",
    () => loadTranslatedPage(import("../pages/routing"), ["models"]),
    (search) => ({ tab: tabOf(search.tab, ["presets", "defaults", "sources"] as const), preset: text(search.preset) }),
    // A link to a preset (a bell, a bookmark, ?preset=) was made when presets were the first tab.
    (search) => {
      if (search.tab === undefined && search.preset)
        throw redirect({ to: "/routing", search: { tab: "presets", preset: search.preset }, replace: true });
    },
  ),
  shellPage(
    "/pricing",
    () => loadTranslatedPage(import("../pages/pricing"), ["pricing", "models"]),
    (search) => ({
      tab: tabOf(search.tab, ["rules", "rates", "policy"] as const),
      price: text(search.price),
      // the policy's row the palette led here to (settings-drafts.tsx)
      setting: text(search.setting),
    }),
  ),
  // The pages the design folded into tabs and drawers keep their addresses: a link, a bookmark or the bell's old
  // target lands on the tab or the open row that has them now.
  movedPage("/models/$modelId", ({ modelId = "" }) => ({ to: "/models", search: { model: modelId } })),
  movedPage("/routing-presets", () => ({ to: "/routing", search: { tab: "presets" } })),
  movedPage("/source-classes", () => ({ to: "/routing", search: { tab: "sources" } })),
  movedPage("/exchange-rates", () => ({ to: "/pricing", search: { tab: "rates" } })),
  shellPage("/plugins", () => loadTranslatedPage(import("../pages/plugins"))),
  shellPage("/plugins/web", () => loadTranslatedPage(import("../pages/plugins"))),
  shellPage("/plugins/file", () => loadTranslatedPage(import("../pages/plugins"))),
] as const;
