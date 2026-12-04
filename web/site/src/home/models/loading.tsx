import type { Schemas } from "@axiom/api";
import { placeholderText } from "@axiom/ui";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { buildCatalog } from "./catalog";

// What the models pages are drawn with while their data is on its way (POLISH.md「加载」): the page's own parts, filled
// with the shape of an answer. Nothing here is read as a number or a word: the loading look turns every line of text into
// a bar as wide as the text and every figure into a block, hides the drawing from assistive technology and takes it out
// of reach, so a figure here never shows as a figure (it is not 0, it is not there). The values only decide how many rows
// there are and how wide a line runs.

const count = 8;
const makers = 4;
const weeks = 12;
function one<T>(make: (n: number) => T) {
  return Array.from({ length: count }, (_, n) => make(n));
}

const rate = (item: Schemas["ModelItem"]): Schemas["ModelRate"] => ({
  service_tier: "standard",
  item,
  unit: "token",
  amount: "1",
  headline: true,
  display_amount: "1",
  display_per: 1_000_000,
});

const loadingModels: Schemas["PublicModel"][] = one((n) => ({
  id: `m${n % makers}/m${n}`,
  name: placeholderText(10 + (n % 3) * 3),
  author: `m${n % makers}`,
  author_name: placeholderText(8),
  description: placeholderText(96),
  description_zh: placeholderText(48),
  released: "2000-01-01",
  context_length: 128_000,
  max_output: 8_000,
  streams: true,
  abilities: [],
  type: "text",
  reference_pricing: { currency: "USD", basis: [], rates: [rate("input"), rate("output")] },
}));

// Each model a little less used than the one before, so the rankings have an order to draw.
const loadingStats: Schemas["ModelStats"][] = loadingModels.map((model, n) => ({
  model: model.id,
  tokens_today: (count - n) * 1e8,
  tokens_week: (count - n) * 7e8,
  tokens_month: (count - n) * 3e9,
  weekly_tokens: Array.from({ length: weeks }, (_, week) => (count - n) * (week + 1) * 1e8),
  week_change: 0.1,
  rank: n + 1,
  share: 1 / count,
  first_token_ms_p50: 500 + n * 50,
  tokens_per_second_p50: 100 - n * 5,
  availability: { counted: 1000, failed: 1 },
}));

export const loadingLines: Schemas["Line"][] = one((n) => ({
  id: `l${n}`,
  name: placeholderText(10),
  region: placeholderText(6),
  trains_on_requests: "no",
  retention_days: 30,
  models: loadingModels.map((model) => model.id),
  daily_availability: Array.from({ length: 7 }, (_, day) => ({
    day: `2000-01-0${day + 1}`,
    counted: 1000,
    failed: 0,
  })),
  availability: { counted: 1000, failed: 1 },
  first_token_ms_p50: 500 + n * 50,
  tokens_per_second_p50: 100 - n * 5,
  tokens_week: (count - n) * 7e8,
}));

// The list's and a model's page's catalog, and the models pages' (models, their numbers, the day they run to).
export const loadingCatalog = buildCatalog(loadingModels, loadingStats);
export const loadingBoard = { models: loadingModels, stats: loadingStats, through: "2000-01-07" };

// Placeholder is a skeleton's content: the page's own parts, drawn with the placeholders above, whose links go nowhere.
// The parts build their links from the model's ID, so the placeholders' would be addresses on this site that are not
// pages; the links lose their target as the skeleton is drawn, and the parts keep their size.
export function Placeholder({ children }: { children: ReactNode }) {
  const end = useRef<HTMLTemplateElement>(null);
  useLayoutEffect(() => {
    for (const link of end.current?.closest("[data-loading]")?.querySelectorAll("a[href]") ?? []) {
      link.removeAttribute("href");
    }
  });
  return (
    <>
      {children}
      <template ref={end} />
    </>
  );
}
