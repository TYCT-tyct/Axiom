import s from "./order-chips.module.css";

export function OrderChips({ items, arrow }: { items: readonly { code: string; name: string }[]; arrow: string }) {
  return (
    <span className={s.order}>
      {items.map(({ code, name }, at) => (
        <span key={code} className={s.step}>
          {at > 0 && <span aria-hidden="true">{arrow}</span>}
          <span className={s.chip}>{name}</span>
        </span>
      ))}
    </span>
  );
}
