import { adminBoard as a } from "../board-classes";
import type { AdminShellProps } from "./admin-shell";
import { useShownTitle } from "./page-title";

// The open page's entry in the navigation, the main one or the settings'.
const hereOf = ({ groups, settings }: AdminShellProps) =>
  [...groups, ...(settings?.groups ?? [])].flatMap((group) => group.entries).find((entry) => entry.current);

// Where the page is (the board's .qbc): 管理后台, back to the first page, then the open page's name in the navigation.
export function Crumbs(props: AdminShellProps) {
  const { homeHref, link: Link, text } = props;
  const here = hereOf(props);
  const settings = props.settings?.groups.some((group) => group.entries.some((entry) => entry.current));
  const up = (href: string, label: string) => (
    <Link href={href} className={a.up}>
      <span className={a.qbci}>
        <b>{label}</b>
      </span>
    </Link>
  );
  const sep = (
    <span className={a.qbcs} aria-hidden="true">
      {"/"}
    </span>
  );
  return (
    <nav className={a.crumbs} aria-label={text.location}>
      {up(homeHref, text.root)}
      {settings && props.settings && (
        <>
          {sep}
          {up(props.settings.entry.href, props.settings.entry.label)}
        </>
      )}
      {here && (
        <>
          {sep}
          <span className={a.current} aria-current="page">
            <span className={a.qbci}>
              <b>{here.label}</b>
            </span>
          </span>
        </>
      )}
    </nav>
  );
}

export function PhoneTitle(props: AdminShellProps) {
  const name = useShownTitle() ?? hereOf(props)?.label;
  return (
    <nav className={a.crumbs} aria-label={props.text.location}>
      <span className={a.current}>
        <span className={a.qbci}>
          <b>{name}</b>
        </span>
      </span>
    </nav>
  );
}
