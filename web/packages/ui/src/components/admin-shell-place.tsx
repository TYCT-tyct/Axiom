import type { AdminShellProps } from "./admin-shell";
import s from "./admin-shell.module.css";
import { useShownTitle } from "./page-title";

// The open page's entry in the navigation, the main one or the settings'.
const hereOf = ({ groups, settings }: AdminShellProps) =>
  [...groups, ...(settings?.groups ?? [])].flatMap((group) => group.entries).find((entry) => entry.current);

// Where the page is (the board's .qbc): 管理后台, back to the first page, then the open page's name in the navigation.
export function Crumbs(props: AdminShellProps) {
  const { homeHref, link: Link, text } = props;
  const here = hereOf(props);
  return (
    <nav className={s.crumbs} aria-label={text.location}>
      <Link href={homeHref} className={s.crumb}>
        {text.root}
      </Link>
      {here ? (
        <>
          <span className={s.slash} aria-hidden="true" />
          <span className={s.here} aria-current="page">
            {here.label}
          </span>
        </>
      ) : null}
    </nav>
  );
}

// On a phone the bar names the page (the board's ad-p), whose own heading the page body then keeps for screen readers
// only: the title the page gave, or its entry's name in the navigation.
export function PhoneTitle(props: AdminShellProps) {
  const name = useShownTitle() ?? hereOf(props)?.label;
  return name ? (
    <span className={s.title} aria-hidden="true">
      {name}
    </span>
  ) : null;
}
