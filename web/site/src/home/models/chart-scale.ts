// The arithmetic of the models pages' charts (chart.tsx): the y scale, the stacking and the paths, in the drawing's own
// box of plotWidth × plotHeight units, which the SVG stretches to the plot's size.

export const plotWidth = 1000;
export const plotHeight = 200;

// niceStep rounds a step up to 1, 2, 2.5, 5 or 10 times a power of ten, so gridlines fall on round numbers.
export function niceStep(raw: number) {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 2.5 ? 2.5 : lead <= 5 ? 5 : 10) * power;
}

export type Scale = { top: number; ticks: number[] };

// The scale over values from 0: about four round steps, the top one a little above the largest value, never fewer than
// two; nothing to draw still gets a scale of one step.
export function scaleOf(max: number, steps = 4): Scale {
  const raw = Math.max(0, max) * 1.06;
  const step = niceStep(raw / steps);
  const n = raw > 0 ? Math.max(2, Math.ceil(raw / step - 1e-9)) : 1;
  return { top: step * n, ticks: Array.from({ length: n }, (_, k) => step * (k + 1)) };
}

// stack adds each series onto the ones before it, a missing value counting 0.
export function stack(series: readonly (readonly (number | undefined)[])[]): number[][] {
  const out: number[][] = [];
  let floor: number[] = [];
  for (const values of series) {
    floor = values.map((value, at) => (floor[at] ?? 0) + (value ?? 0));
    out.push(floor);
  }
  return out;
}

export const xAt = (index: number, n: number) => (n <= 1 ? plotWidth / 2 : (index / (n - 1)) * plotWidth);
export const yAt = (value: number, top: number) =>
  plotHeight - (Math.min(Math.max(value, 0), top) / (top || 1)) * plotHeight;

// linePath draws a series through its points, lifting the pen over a missing one; a lone point is a dot.
export function linePath(values: readonly (number | undefined)[], top: number) {
  let path = "";
  let pen = false;
  values.forEach((value, at) => {
    if (value === undefined || !Number.isFinite(value)) {
      pen = false;
      return;
    }
    const point = `${xAt(at, values.length).toFixed(1)} ${yAt(value, top).toFixed(1)}`;
    const lone = values[at - 1] === undefined && values[at + 1] === undefined;
    path += `${pen ? "L" : "M"}${point}${lone ? "h0" : ""}`;
    pen = true;
  });
  return path;
}

// areaPath fills between a stacked series and the one under it.
export function areaPath(upper: readonly number[], lower: readonly number[], top: number) {
  const n = upper.length;
  const over = upper.map((value, at) => `${at ? "L" : "M"}${xAt(at, n).toFixed(1)} ${yAt(value, top).toFixed(1)}`);
  const under = lower
    .map((value, at) => [at, value] as const)
    .reverse()
    .map(([at, value]) => `L${xAt(at, n).toFixed(1)} ${yAt(value, top).toFixed(1)}`);
  return `${over.join("")}${under.join("")}Z`;
}

// The slot a pointer at a fraction of the plot's width reads.
export const slotAt = (fraction: number, n: number) =>
  n <= 1 ? 0 : Math.round(Math.min(Math.max(fraction, 0), 1) * (n - 1));

// The availability chart's floor: a whole percent under the worst day, never above 99%, so small dips still show.
export function availabilityFloor(ratios: readonly number[]) {
  const worst = Math.min(1, ...ratios);
  return Math.min(99, Math.floor(worst * 100 - 0.05));
}
