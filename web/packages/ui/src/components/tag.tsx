import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { board } from "../board-classes";
import { classes } from "../classes";
import { Icon, type IconName } from "./icon";
import s from "./tag.module.css";

const tones = {
  neutral: s.neutral,
  ok: s.ok,
  warn: s.warn,
  bad: s.bad,
  accent: s.accent,
} as const;

// Tag names a state or a kind in a few words (the board's .qtag shape). A state sits on an opaque tint of its colour
// with words tuned to about 5:1 on it (the admin's adDot), so a tag reads the same on a hovered or selected row. dot
// adds the state's dot before the words, for a status; an icon may stand beside the words, never for them.
export function Tag({
  tone = "neutral",
  dot = false,
  icon,
  children,
}: {
  tone?: keyof typeof tones;
  dot?: boolean;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <span className={classes(board.qtag, tones[tone], dot && s.dotted, icon && s.withIcon)}>
      {dot ? <i className={s.dot} aria-hidden="true" /> : null}
      {icon ? <Icon name={icon} width="12" height="12" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

// The reminders a name may still carry as a tag (the design's 状态和标签: 带底色的标签只用在名字后面、要提醒的少数地方),
// each with its colour: what was switched off in grey, what wants watching in yellow, a price that loses money in red,
// and what is new or the default in the accent. Every other state is a StatusDot.
export const reminders = {
  disabled: "neutral",
  lowBalance: "warn",
  new: "accent",
  unsaved: "warn",
  belowFloor: "bad",
  aboveSale: "bad",
  platformDefault: "accent",
  default: "accent",
} as const satisfies Record<string, keyof typeof tones>;

export function Reminder({ kind }: { kind: keyof typeof reminders }) {
  const { t } = useTranslation("common");
  return <Tag tone={reminders[kind]}>{t(`reminder.${kind}`)}</Tag>;
}
