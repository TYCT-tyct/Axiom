import s from "./initial.module.css";

// Initial is a thing's first letter in a square, before its name in a list (the admin's upstream accounts, adSq). The
// name beside it says the same, so the letter is hidden from a screen reader.
export function Initial({ name }: { name: string }) {
  return (
    <span className={s.root}>
      <span aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>
    </span>
  );
}
