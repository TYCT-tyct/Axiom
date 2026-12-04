// The abilities a model list can be filtered by. Apart from the catalog component so that a route can validate its
// search without loading the page.
export const modelAbilities = [
  "tools",
  "images",
  "documents",
  "reasoning",
  "prompt_cache",
  "structured_output",
  "web_search",
  "code_execution",
  "file_search",
] as const;
