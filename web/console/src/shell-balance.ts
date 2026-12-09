import { can, useSession } from "@axiom/app";
import { useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { balanceQuery, usageStatisticsQuery } from "./queries";
import { historyDays, runway } from "./shell-runway";

// What the bar and the balance popover show of the balance: the balance itself and the runway it lasts at the pace of
// the last days' spend.

// An amount as the board sets it in the balance popover: the currency, the whole units large, the fraction small.
function parts(money: string) {
  const [, currency = "", whole = money, fraction = ""] = /^(.*?)(\d[\d,]*)(\.\d+.*)?$/.exec(money) ?? [];
  return { balanceCurrency: currency, balanceWhole: whole, balanceFraction: fraction };
}

// The balance as the bar shows it, or what stands in for it while it loads or when it cannot be read.
export function useBalanceText() {
  const { t } = useTranslation();
  const session = useSession();
  const format = useFormat();
  const balance = useQuery({ ...balanceQuery, enabled: can(session, "balance.view") });
  const shown = balance.isError
    ? t("shell.balanceUnavailable")
    : balance.data
      ? format.money(balance.data.available)
      : "—";
  return { balance: shown, ...parts(shown) };
}

const hourMs = 3_600_000;

// The balance popover's runway and the timeline under it, from the balance and the last days' spend in the usage
// rollups. Asked for once the popover has been opened, not with the first screen; the line and the timeline are left
// out when there is no spend to go by, or its history is still being filled in. The board's words for them are replaced
// by the computed ones, which `labels` carries by the board's own keys.
export function useRunway(open: boolean) {
  const { t } = useTranslation();
  const format = useFormat();
  return runwayParts(useSpendHistory(open), format, t);
}

// The balance and the last days' spend, once the popover has been opened and the session may see both.
function useSpendHistory(open: boolean) {
  const session = useSession();
  const [asked, setAsked] = useState(false);
  if (open && !asked) setAsked(true);
  const allowed = asked && can(session, "balance.view") && can(session, "calls.view");
  const balance = useQuery({ ...balanceQuery, enabled: allowed });
  const until = Math.floor(Date.now() / hourMs) * hourMs;
  const since = new Date(until - historyDays * 24 * hourMs).toISOString();
  const statistics = useQuery(
    usageStatisticsQuery({ since, until: new Date(until).toISOString(), granularity: "day" }, allowed),
  );
  const available = balance.data?.available;
  return {
    available,
    spend: statistics.data?.totals?.find((total) => total.spend?.currency === available?.currency)?.spend,
    complete: statistics.data?.backfill_complete !== false,
  };
}

function runwayParts(
  { available, spend, complete }: ReturnType<typeof useSpendHistory>,
  format: ReturnType<typeof useFormat>,
  t: TFunction,
) {
  const found =
    available && spend && complete
      ? runway(BigInt(available.amount), BigInt(spend.amount ?? "0"), new Date())
      : undefined;
  if (!found || !spend)
    return {
      values: { noRunway: true },
      bar: { runFill: "", runMark0: "", runMark1: "" },
      labels: {} as Record<string, string>,
    };
  const [first, second] = found.marks;
  const mark = (at?: number) => (at === undefined ? "display: none" : `left: ${at * 100}%`);
  const average = format.money({
    amount: String(BigInt(spend.amount ?? "0") / BigInt(historyDays)),
    currency: spend.currency ?? "",
  });
  return {
    values: { noRunway: false },
    // the bar's styles are the board's own attributes, so they travel as text (manifest/shell.ts)
    bar: { runFill: `width: ${found.fill * 100}%`, runMark0: mark(first?.at), runMark1: mark(second?.at) },
    labels: {
      md1f3e891d3: t("shell.runway", { average }),
      m3bb8a15d6e: format.day(found.out),
      m47912ebb84: first ? format.monthName(first.month) : "",
      m57844391cf: second ? format.monthName(second.month) : "",
    },
  };
}
