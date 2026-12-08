import type { AdminSchemas } from "@axiom/api";
import { Cluster, Text, useFormat } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { billingItems } from "./catalog";
import { showRate } from "./price-fields";

// The two prices people compare first, input and output, as they read them: per million tokens.
// compact is the sale table's way (the board's "¥9.00 / ¥72.00"): the two numbers and the currency, the table saying what
// they are.
export function Price({
  schedule,
  compact = false,
}: {
  schedule: AdminSchemas["PriceSchedule"] | undefined;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const { decimal } = useFormat();
  if (!schedule) {
    return <>{"—"}</>;
  }
  const shown = billingItems.filter((item) => item === "input" || item === "output");
  if (compact) {
    return (
      <Text as="span" numeric nowrap>
        {shown
          .map((item) => (schedule.rates[item] === undefined ? "—" : decimal(showRate(item, schedule.rates[item]))))
          .join(" / ")}{" "}
        <Text as="span" size="sm" tone="faint">
          {schedule.currency}
        </Text>
      </Text>
    );
  }
  return (
    <Cluster gap={8}>
      {shown.map((item) => {
        const price = schedule.rates[item];
        return (
          <Text key={item} as="span" numeric nowrap>
            <Text as="span" size="sm" tone="faint">
              {t(`models.item.${item}`)}
            </Text>{" "}
            {price === undefined ? "—" : decimal(showRate(item, price))}
          </Text>
        );
      })}
      <Text as="span" size="sm" tone="faint">
        {schedule.currency}
      </Text>
    </Cluster>
  );
}
