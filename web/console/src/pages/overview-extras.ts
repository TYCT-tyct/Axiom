import type { Schemas } from "@axiom/api";
import type DesktopOverview from "@axiom/boards/AxApp/regions/Overview";
import type { useFormat } from "@axiom/ui";
import type { TFunction } from "i18next";
import { callStatusKind } from "./calls-data";
import {
  axisLabels,
  hourlyRequests,
  isAbnormal,
  type LastHour,
  LIVE_CALLS,
  type LiveHour,
  lastHour,
  liveBars,
  midStyle,
} from "./overview-live";
import { seriesColor } from "./usage-model";

// What the overview adds to the board's own figures: the live bar, the median first token, and the recent requests. Each
// takes what its queries gave, and says nothing while they have given nothing.

type DesktopProps = Parameters<typeof DesktopOverview>[0];
type RequestRow = DesktopProps["rows"]["requests0"][number];
type Statistics = Schemas["UsageStatistics"];
type Call = Schemas["Call"];
type Format = Pick<ReturnType<typeof useFormat>, "money" | "number" | "hour">;

// ttftOf is the median time to first token of the month with the share of calls that succeeded: both over the month
// window of the rollups, all currencies together (a call's success has no currency).
export function ttftOf(statistics: Statistics | undefined, t: TFunction) {
  if (!statistics) {
    return { ttft: "—", ttftNote: HELD };
  }
  const requests = (statistics.totals ?? []).reduce((sum, row) => sum + BigInt(row.requests ?? "0"), 0n);
  const successes = (statistics.totals ?? []).reduce((sum, row) => sum + BigInt(row.successes ?? "0"), 0n);
  const median = statistics.first_token_median_ms;
  return {
    ttft: median === undefined ? "—" : t("overview.ttftValue", { seconds: (median / 1000).toFixed(2) }),
    ttftNote:
      requests === 0n
        ? t("overview.ttftNone")
        : t("overview.successRate", { rate: (Number((successes * 10_000n) / requests) / 100).toFixed(2) }),
  };
}

export type LiveInput = {
  day: Statistics | undefined;
  week: Statistics | undefined;
  hour: { data: { data: Call[]; next_cursor: string | null } | undefined };
  currency: string | undefined;
};

const dotOf = (hour: LastHour) => (isAbnormal(hour) ? "qlvd bad" : hour.calls === 0 ? "qlvd idle" : "qlvd ok");

function noteOf(hour: LastHour, t: TFunction) {
  if (hour.calls === 0) {
    return t("overview.liveNone");
  }
  const calls = hour.more ? `${hour.calls}+` : String(hour.calls);
  return t(hour.failed > 0 ? "overview.liveFailed" : "overview.live", {
    calls,
    failed: hour.failed,
    switched: hour.switched,
  });
}

// HELD is a blank that keeps its line: a line of the board with no text draws no height, so the answer would push the
// page down when it comes (the overview's CLS, e2e/vitals.spec.ts). The same goes for the recent list's rows.
export const HELD = "\u00a0";
const RECENT_ROWS = 5;

// liveOf is the status bar: the rolling hour's calls say the state, the 24 hourly rollups draw the bars and the day's
// count, and the 7 daily rollups give the daily spend average. A part whose query has not answered stays blank.
export function liveOf(input: LiveInput, format: Format, t: TFunction, now = new Date()) {
  const hours = hourlyRequests(input.day, now);
  const axis = hours && axisLabels(hours, t, now);
  return {
    text: { ...hourText(input, t), ...dayText(input, hours, format, t), ...axisText(axis) },
    liveBars0: hours
      ? liveBars(hours).map((bar) => ({ key: bar.key, kind: "0" as const, f0: bar.style, f1: bar.cls }))
      : [],
    liveMidStyle: axis ? midStyle(axis.midnightShare) : "",
  };
}

// The rolling hour's state, its note and its dot.
function hourText(input: LiveInput, t: TFunction) {
  const last =
    input.hour.data && lastHour(input.hour.data.data.slice(0, LIVE_CALLS), input.hour.data.next_cursor !== null);
  return {
    liveState: t(last ? (isAbnormal(last) ? "overview.liveAbnormal" : "overview.liveNormal") : "overview.liveUnknown"),
    liveNote: last ? noteOf(last, t) : HELD,
    liveDot: last ? dotOf(last) : "qlvd idle",
  };
}

// The day's count and the week's daily spend average.
function dayText(input: LiveInput, hours: LiveHour[] | undefined, format: Format, t: TFunction) {
  const day = hours?.reduce((sum, hour) => sum + hour.requests, 0n);
  const spend = input.week?.totals?.find((row) => row.spend?.currency === input.currency)?.spend?.amount;
  return {
    liveDay: day === undefined ? "—" : t("overview.liveDay", { formatted: format.number(day) }),
    liveAverage:
      input.week && input.currency
        ? format.money({ amount: (BigInt(spend ?? "0") / 7n).toString(), currency: input.currency })
        : "—",
  };
}

function axisText(axis: ReturnType<typeof axisLabels> | undefined) {
  return { liveAxis0: axis?.first ?? HELD, liveAxis1: axis?.middle ?? HELD, liveAxis2: axis?.now ?? HELD };
}

// recentRowsOf are the newest calls of any status as the board draws them. A failure keeps its reason in the model cell,
// where the slice's narrow layouts still show it; the full time and reason of each error are in the list below the slice.
export function recentRowsOf(
  calls: Call[] | undefined,
  note: string,
  keys: Map<string, string>,
  format: Format,
  t: TFunction,
  now = new Date(),
): RequestRow[] {
  if (note) {
    return [recentRow("empty", "", note, "", "", "", "")];
  }
  if (calls === undefined) {
    return Array.from({ length: RECENT_ROWS }, (_, i) => recentRow(`held${i}`, HELD, HELD, "", "", "", ""));
  }
  const colors = new Map<string, number>();
  return (calls ?? []).map((call) => {
    const at = new Date(call.at);
    const kind = callStatusKind(call);
    const index = colors.get(call.model) ?? colors.size;
    colors.set(call.model, index);
    const model = kind === "fail" ? `${call.error_kind} · ${call.model}` : call.model;
    return recentRow(
      call.id,
      at.toDateString() === now.toDateString() ? format.hour(at) : `${at.getMonth() + 1}/${at.getDate()}`,
      model,
      keys.get(call.key_id) ?? "—",
      kind,
      t(`overview.callStatus.${kind}`),
      format.money(call.price),
      seriesColor(index),
    );
  });
}

function recentRow(
  key: string,
  time: string,
  model: string,
  keyName: string,
  kind: string,
  status: string,
  cost: string,
  color = "",
): RequestRow {
  return {
    key,
    kind: "0",
    f0: "qrq",
    f1: "num mut",
    f2: time,
    f3: "qmn",
    f4: "qmd",
    f5: color ? `background: ${color};` : "",
    f6: "mono",
    f7: model,
    f8: "mono mut",
    f9: keyName,
    f10: kind === "" ? "" : `qsd ${kind === "cancelled" ? "" : kind}`.trim(),
    f11: status,
    f12: "num r",
    f13: cost,
  };
}
