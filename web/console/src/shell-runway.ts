// The balance popover's runway: when the balance runs out at the pace of the last days' spending, and where that day
// falls on a short timeline from today. Computed from the balance and the usage rollups the console already reads.

export const historyDays = 7;
// The timeline's length, as the drawing's: 35 days, with the month starts inside it marked.
const windowDays = 35;
// An estimate further out than this says nothing: a handful of cents of spend would put the date in the next century.
const farthestDays = 3650;

export type Runway = {
  out: Date;
  // How much of the timeline the balance covers, 0 to 1.
  fill: number;
  // The first days of the months inside the timeline, as fractions of it.
  marks: { month: number; at: number }[];
};

const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000);

// runway is undefined when nothing can be said: no spend in the history, no balance left, or a date too far to mean
// anything. Amounts are in billionths, as the API gives them.
export function runway(available: bigint, spent: bigint, now: Date): Runway | undefined {
  if (spent <= 0n || available <= 0n) return undefined;
  const lasting = (available * BigInt(historyDays)) / spent;
  if (lasting > BigInt(farthestDays)) return undefined;
  const days = Number(lasting);
  const today = dayStart(now);
  const marks = [1, 2].flatMap((ahead) => {
    const first = new Date(today.getFullYear(), today.getMonth() + ahead, 1);
    const at = daysBetween(today, first) / windowDays;
    return at < 1 ? [{ month: first.getMonth() + 1, at }] : [];
  });
  return {
    out: new Date(today.getFullYear(), today.getMonth(), today.getDate() + days),
    fill: Math.min(days, windowDays) / windowDays,
    marks,
  };
}
