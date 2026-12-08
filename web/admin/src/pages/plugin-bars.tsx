import { MetricBar, useFormat } from "@axiom/ui";
import type { ReactNode } from "react";
import { HourlyMetric } from "../../../packages/boards/src/ds-admin-supply";

// A plugin card's requests hour by hour as the board draws them (.adplx): bars scaled to the busiest hour, never under
// 6% so a quiet hour is still a bar. The picture says nothing a reader needs alone: label gives the hours' counts for a
// screen reader, and each bar's title the hour it is.
export function PluginTotal({
  requests,
  total,
  label,
  hours,
}: {
  requests: string;
  total: number;
  label: string;
  hours: readonly { at: Date; calls: number }[];
}): ReactNode {
  const format = useFormat();
  const busiest = Math.max(1, ...hours.map((hour) => hour.calls));
  return (
    <HourlyMetric title={requests} value={format.number(total)} label={label}>
      {hours.map((hour) => (
        <MetricBar
          key={hour.at.getTime()}
          height={Math.max(6, (hour.calls / busiest) * 100)}
          title={`${format.hour(hour.at)}　${format.number(hour.calls)}`}
        />
      ))}
    </HourlyMetric>
  );
}
