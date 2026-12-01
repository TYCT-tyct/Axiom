// The month-end forecast the overview and the usage page draw as dashed bars and state as a sum.
//
// Formula, in the amounts the API gives (bigint minor units), for the UTC day d of a month of n days:
//   average   = (spend of days 1..d-1) / (d-1)        the mean of the days that are complete; a day without calls is 0
//   projected = (spend of days 1..d) + (n-d) * average  what is spent, today's part included, plus the days still to come
// Each coming day is drawn at `average`, so the bars and the sum agree. The forecast says nothing before the month has
// one complete day, when nothing has been spent in the complete days, and on the last day: there is nothing to project.

export type MonthForecast = {
  average: bigint;
  projected: bigint;
  // the days of the month after today, each as high as the average
  comingDays: number[];
};

export function monthForecast(
  daily: ReadonlyMap<number, bigint> | undefined,
  day: number,
  days: number,
): MonthForecast | undefined {
  if (!daily || day < 2 || day >= days) {
    return undefined;
  }
  let complete = 0n;
  let spent = 0n;
  for (const [at, amount] of daily) {
    if (at < day) {
      complete += amount;
    }
    if (at <= day) {
      spent += amount;
    }
  }
  if (complete <= 0n) {
    return undefined;
  }
  const average = complete / BigInt(day - 1);
  const comingDays = Array.from({ length: days - day }, (_, i) => day + 1 + i);
  return { average, projected: spent + BigInt(comingDays.length) * average, comingDays };
}
