import { useTranslation } from "react-i18next";
import { useFormat } from "../format";

// ListTime is a moment as a list's cell, a card line or a page head writes it, after the design: the last hour in words
// ("刚刚", "8 分钟前"), an older one as "11-23 13:41" (the year too when it is not this one), in the viewer's zone
// (docs/frontend.md「列表里的时间」). The title holds the full moment with its zone, so the exact time is a hover away,
// and the drawer writes it in full.
export function useListTime(at: string | undefined) {
  const { t } = useTranslation("common");
  const format = useFormat();
  if (!at) return { text: "—" };
  const moment = new Date(at);
  const now = new Date();
  const minutes = Math.floor((now.getTime() - moment.getTime()) / 60_000);
  // A moment ahead of this clock is not "just now": it is written out like an older one.
  const text =
    minutes < 0 || minutes >= 60
      ? format.shortDateTime(moment, now)
      : minutes === 0
        ? t("listTime.now")
        : t("listTime.minutes", { count: minutes });
  return { text, title: format.dateTime(moment) };
}

export function ListTime({ at }: { at: string | undefined }) {
  const { text, title } = useListTime(at);
  if (!at) return text;
  return (
    <time dateTime={at} title={title}>
      {text}
    </time>
  );
}
