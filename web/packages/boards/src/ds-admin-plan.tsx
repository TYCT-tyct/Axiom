import { PaceBar } from "@axiom/ui";

// A plan card's price, large, with the currency and the cents in the smaller second size (adBig): `text` is the amount as
// the viewer's formatter writes it, so the currency is whatever precedes the digits.
export function PlanPrice({ text }: { text: string }) {
  const [, currency = "", whole = text, cents = ""] = text.match(/^(\D*)([\d,]+)(.*)$/u) ?? [];
  return (
    <div className="adplp">
      <b className="qbig">
        <span className="cy">{currency}</span>
        {whole}
        <span className="ct">{cents}</span>
      </b>
    </div>
  );
}

// How much of the whole a plan holds, a bar across the card with its words under it (adplb).
export function ShareBar({ label, percent, children }: { label: string; percent: number; children: string }) {
  return (
    <div className="adplb">
      <PaceBar label={label} value={percent} max={100} warn={false} width="fill" />
      <span className="num mut">{children}</span>
    </div>
  );
}
