// The board draws every point of the figure as an absolute `M x y L x y … Z` with one decimal. Written as the step from
// the point before, each point takes about 60% of the bytes and lands on the same tenth: coordinates are kept as whole
// tenths, so a step is exact and nothing rounds.
export type Subpath = { points: [number, number][]; closed: boolean };

const tenths = (text: string) => Math.round(Number(text) * 10);

// parsePath reads M, L, m, l and Z (the only commands the figure uses) into absolute points in tenths.
export function parsePath(d: string): Subpath[] {
  const paths: Subpath[] = [];
  let cursor: [number, number] = [0, 0];
  let start = cursor;
  for (const [, command = "", args = ""] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const kind = command.toUpperCase();
    if (kind === "Z") {
      (paths.at(-1) as Subpath).closed = true;
      cursor = start;
      continue;
    }
    if (kind !== "M" && kind !== "L") throw new Error(`path command ${command} is not handled`);
    const n = [...args.matchAll(/-?\d*\.?\d+/g)].map((m) => tenths(m[0]));
    for (let i = 0; i < n.length; i += 2) {
      const [x, y] = [n[i] as number, n[i + 1] as number];
      cursor = command === kind ? [x, y] : [cursor[0] + x, cursor[1] + y];
      if (kind === "M" && i === 0) {
        paths.push({ points: [], closed: false });
        start = cursor;
      }
      (paths.at(-1) as Subpath).points.push(cursor);
    }
  }
  return paths;
}

// A number of tenths as short as it can be written: "-2", ".8", "12.5".
function write(tenth: number) {
  const whole = Math.trunc(Math.abs(tenth) / 10);
  const fraction = Math.abs(tenth) % 10;
  const digits = fraction ? `${whole || ""}.${fraction}` : String(whole);
  return tenth < 0 ? `-${digits}` : digits;
}

const list = (numbers: number[]) =>
  numbers.map(write).reduce((out, next, i) => {
    const prior = write(numbers[i - 1] as number);
    return i === 0
      ? next
      : next.startsWith("-") || (next.startsWith(".") && prior.includes("."))
        ? out + next
        : `${out} ${next}`;
  }, "");

export function relativePath(d: string): string {
  let cursor: [number, number] = [0, 0];
  return parsePath(d)
    .map(({ points, closed }, n) => {
      const [first, ...rest] = points as [[number, number], ...[number, number][]];
      const begin = n === 0 ? `M${list(first)}` : `m${list([first[0] - cursor[0], first[1] - cursor[1]])}`;
      let at = first;
      const steps = rest.flatMap((point) => {
        const step = [point[0] - at[0], point[1] - at[1]];
        at = point;
        return step;
      });
      // after a Z the cursor is back at the subpath's start, otherwise at its last point
      cursor = closed ? first : at;
      return `${begin}${steps.length ? `l${list(steps)}` : ""}${closed ? "z" : ""}`;
    })
    .join("");
}

// relativeFigure rewrites every path's `d` in an SVG document.
export const relativeFigure = (svg: string) =>
  svg.replace(/ d="([^"]*)"/g, (_, d: string) => ` d="${relativePath(d)}"`);
