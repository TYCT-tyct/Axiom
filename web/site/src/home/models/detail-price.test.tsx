// @vitest-environment jsdom
import i18next from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../../packages/ui/src/i18n";
import en from "../../locales/en";
import zh from "../../locales/zh";
import { buildCatalog } from "./catalog";
import { PriceSection } from "./detail-price";
import type { DetailData } from "./model-detail";

const rerank = {
  id: "acme/rank",
  name: "rank",
  author: "acme",
  context_length: 4096,
  streams: false,
  abilities: [],
  type: "rerank" as const,
  reference_pricing: {
    currency: "USD" as const,
    basis: [],
    rates: [
      {
        item: "web_search" as const,
        service_tier: "standard" as const,
        unit: "use" as const,
        amount: "0.002",
        headline: true,
        display_amount: "0.002",
        display_per: 1 as const,
      },
    ],
  },
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("axiom.language", "en");
  startI18n("site", { en, zh });
});
afterEach(() => vi.unstubAllGlobals());

it("shows a rerank model priced only per search as that price, with the catalog's unit", async () => {
  const entry = buildCatalog([rerank]).byId.get("acme/rank");
  expect(entry?.search).toEqual({ text: "0.002", value: 0.002, unit: "use" });
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <PriceSection data={{ entry } as DetailData} />
      </I18nextProvider>,
    ),
  );
  expect(host.textContent).toContain("Search");
  expect(host.textContent).toContain("0.002");
  expect(host.textContent).toContain("per call");
  act(() => root.unmount());
});
