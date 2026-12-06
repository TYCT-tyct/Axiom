// The policy's ratios are decimal text (0.03), shown and typed as percentages (3). Both directions move the decimal
// point by two places in the text, never through a float, so a typed 3.3 is stored as exactly 0.033.

// A percentage from 0 to 1000 (a ratio from 0 to 10, the server's bounds) with at most 13 decimals, so the ratio has
// at most the 15 the server reads.
const percentText = /^(\d{1,4})(?:\.(\d{1,13}))?$/;

// shift is the decimal text whole.fraction times 10^by (by is 2 or -2), with no leading or trailing zeros left over.
function shift(whole: string, fraction: string, by: number) {
  const digits = whole + fraction;
  const point = whole.length + by;
  const padded = point < 1 ? "0".repeat(1 - point) + digits : digits.padEnd(point, "0");
  const at = Math.max(point, 1);
  const integer = padded.slice(0, at).replace(/^0+(?=\d)/, "");
  const decimals = padded.slice(at).replace(/0+$/, "");
  return decimals ? `${integer}.${decimals}` : integer;
}

// ratioOfPercent is the ratio a typed percentage means, or null when the text is not a percentage from 0 to 1000.
export function ratioOfPercent(text: string): string | null {
  const match = percentText.exec(text.trim());
  if (!match) return null;
  const [, whole = "0", fraction = ""] = match;
  if (Number(whole) > 1000 || (Number(whole) === 1000 && /[1-9]/.test(fraction))) return null;
  return shift(whole, fraction, -2);
}

// percentOfRatio is the percentage a stored ratio means.
export function percentOfRatio(ratio: string): string {
  const [whole = "0", fraction = ""] = ratio.split(".");
  return shift(whole, fraction, 2);
}
