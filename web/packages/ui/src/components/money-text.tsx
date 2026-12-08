import { type Money, useFormat } from "../format";

// MoneyText is an amount as a list, a card or a figure shows it, with the exact amount in its title, a hover away
// (docs/frontend.md「列表里的金额」). Where the two read the same there is no title to repeat the text.
export function MoneyText({ money }: { money: Money }) {
  const format = useFormat();
  const shown = format.money(money);
  const exact = format.exact(money);
  return <span title={exact === shown ? undefined : exact}>{shown}</span>;
}
