import type { SettingEntry } from "../settings-registry";

// The pricing policy's rows (pricing/price-policy.tsx): all money, all one write.
const pricing = <K extends "floor" | "change" | "up" | "byok">(key: K) =>
  ({
    page: "pricing",
    operation: "updatePricePolicy",
    plain: true,
    risk: "money",
    label: `setting.pricing.${key}`,
    detail: `setting.pricing.${key}Detail`,
  }) as const;

export const pricingSettings = {
  "pricing.floor": pricing("floor"),
  "pricing.change": pricing("change"),
  "pricing.up": pricing("up"),
  "pricing.byok": pricing("byok"),
} as const satisfies Record<string, SettingEntry>;
