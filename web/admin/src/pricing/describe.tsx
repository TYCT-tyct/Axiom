import type { AdminSchemas } from "@axiom/api";
import { useFormat } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { percent } from "../models/catalog";

// A multiplier with at least two decimal places, as the board writes one (参考价 × 1.20); a longer one is kept whole.
function twoPlaces(value: string) {
  const [whole = "0", fraction = ""] = value.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

// A rule method in one line, in the units a person thinks in: a markup or margin as a percentage.
export function MethodSummary({ method }: { method: AdminSchemas["PricingMethod"] }) {
  const { t } = useTranslation();
  const { decimal } = useFormat();
  if (method.kind === "cost_plus" && method.markup_ratio !== undefined) {
    return <>{t("pricing.describe.markup", { percent: decimal(percent(method.markup_ratio)) })}</>;
  }
  if (method.kind === "cost_plus" && method.margin_ratio !== undefined) {
    return <>{t("pricing.describe.margin", { percent: decimal(percent(method.margin_ratio)) })}</>;
  }
  if (method.kind === "reference_multiplier") {
    return (
      <>
        {t("pricing.describe.reference", {
          multiplier: method.multiplier ? twoPlaces(method.multiplier) : "—",
        })}
      </>
    );
  }
  if (method.kind === "default_multiplier") {
    return <>{t("pricing.describe.tiered", { multiplier: method.multiplier ? decimal(method.multiplier) : "—" })}</>;
  }
  return <>{t("pricing.describe.fixed", { currency: method.schedule?.currency ?? "—" })}</>;
}
