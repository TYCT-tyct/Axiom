import s from "./bar-links.module.css";

// BarLinks are the console bar's ways to the website's pages, before the balance (topbar board .tbql): the bar changes
// in place into the website's, so they are plain links to another document, not the console's router.
export function BarLinks({ links }: { links: { href: string; label: string }[] }) {
  return (
    <span className={s.root}>
      {links.map((link) => (
        <a key={link.href} href={link.href} className={s.link}>
          {link.label}
        </a>
      ))}
    </span>
  );
}
