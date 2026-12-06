import { useFormat } from "@axiom/ui";
import type { ReactNode } from "react";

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
  return (
    <div className="adplm">
      <div>
        <span>{requests}</span>
        <b className="qbig num">{format.number(total)}</b>
      </div>
      <PluginBars label={label} hours={hours} />
    </div>
  );
}

function PluginBars({ label, hours }: { label: string; hours: readonly { at: Date; calls: number }[] }) {
  const format = useFormat();
  const busiest = Math.max(1, ...hours.map((hour) => hour.calls));
  return (
    <div role="img" aria-label={label} className="adplx">
      {hours.map((hour) => (
        <i
          key={hour.at.getTime()}
          style={{ height: `${Math.max(6, (hour.calls / busiest) * 100)}%` }}
          title={`${format.hour(hour.at)}　${format.number(hour.calls)}`}
        />
      ))}
    </div>
  );
}
