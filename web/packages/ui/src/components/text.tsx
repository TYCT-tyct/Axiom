import type { ReactNode } from "react";
import { classes } from "../classes";
import { Icon, type IconName } from "./icon";
import s from "./text.module.css";

// Text is a run of words in one of the design's text styles, so a page names a style instead of writing one: its tone
// (default --t1, muted --t2, faint --t3, or a state's text colour), its size (14px body, 12px small, or the size of
// what it sits in, a table row's 14px that is 12px on a phone), medium weight
// for a sub-heading, tabular figures for numbers, and the element it is (a paragraph, a span, or an h3 under a card's
// title), with an optional icon before the words. breaks keeps the line breaks a text came with; prose limits the line to a readable measure. Long values wrap anywhere rather than widen the page; lines cuts a
// long text to two lines with an ellipsis, the whole of it still in the DOM for a screen reader and in title for hover.
export function Text({
  as: Element = "p",
  tone = "default",
  size = "md",
  medium = false,
  numeric = false,
  nowrap = false,
  breaks = false,
  prose = false,
  lines,
  title,
  icon,
  children,
}: {
  as?: "p" | "span" | "h3" | "div";
  tone?: "default" | "muted" | "faint" | "ok" | "warn" | "bad";
  size?: "sm" | "md" | "inherit";
  medium?: boolean;
  numeric?: boolean;
  nowrap?: boolean;
  breaks?: boolean;
  prose?: boolean;
  lines?: 2;
  title?: string;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <Element
      className={classes(
        s.root,
        s[tone],
        size === "inherit" ? undefined : s[size],
        medium && s.medium,
        numeric && s.numeric,
        nowrap && s.nowrap,
        breaks && s.breaks,
        prose && s.prose,
        lines && s.lines2,
        icon && s.withIcon,
      )}
      title={title}
    >
      {icon ? <Icon name={icon} className={s.icon} /> : null}
      {children}
    </Element>
  );
}
