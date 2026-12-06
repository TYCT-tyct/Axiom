// A rate as the pricing page writes it. The API keeps each pair once, in alphabetical order, as an exact fraction, and the
// other way round is its exact inverse (docs/domains/billing.md「汇率」); the page turns it to read one or more of the
// quote for one of the base, as the board's "USD → CNY 7.2000" does, and writes it as a decimal only where the fraction
// ends in one, so a rate shown is the rate kept.

type Fraction = { numerator: string; denominator: string };

export type Way = { from: string; to: string; numerator: bigint; denominator: bigint };

// way is the direction a pair reads in: as kept, or the inverse when one base buys less than one quote.
export function way(rate: Fraction & { base: string; quote: string }): Way {
  const numerator = BigInt(rate.numerator);
  const denominator = BigInt(rate.denominator);
  return numerator < denominator
    ? { from: rate.quote, to: rate.base, numerator: denominator, denominator: numerator }
    : { from: rate.base, to: rate.quote, numerator, denominator };
}

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));

// rateText writes n/d with at least four decimal places when the fraction ends (its reduced denominator has no prime
// but 2 and 5), and as "n / d" when it does not.
export function rateText(numerator: bigint, denominator: bigint) {
  const common = gcd(numerator, denominator);
  const [n, d] = [numerator / common, denominator / common];
  let rest = d;
  let places = 0;
  for (const prime of [2n, 5n]) {
    let count = 0;
    while (rest % prime === 0n) {
      rest /= prime;
      count += 1;
    }
    places = Math.max(places, count);
  }
  if (rest !== 1n) return `${n} / ${d}`;
  const shown = Math.max(4, places);
  const digits = ((n * 10n ** BigInt(shown)) / d).toString().padStart(shown + 1, "0");
  return `${digits.slice(0, -shown)}.${digits.slice(-shown)}`;
}

// below says whether a/b is less than c/d, exactly.
export const below = (a: Way, b: Way) => a.numerator * b.denominator < b.numerator * a.denominator;
