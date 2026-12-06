import type { TFunction } from "i18next";
import { expect, it } from "vitest";
import { discrepancyKind } from "./discrepancy-kinds";

const t = ((key: string) => `words:${key}`) as unknown as TFunction;

it("names a known kind in words and shows an unknown one by its code", () => {
  expect(discrepancyKind(t, "amount_mismatch")).toBe("words:discrepancies.kinds.amount_mismatch");
  expect(discrepancyKind(t, "something_new")).toBe("something_new");
  expect(discrepancyKind(t, undefined)).toBe("—");
});
