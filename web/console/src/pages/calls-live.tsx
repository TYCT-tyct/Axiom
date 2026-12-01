import type { Schemas } from "@axiom/api";
import { ButtonRow, Switch } from "@axiom/ui";
import { type InfiniteData, type UseInfiniteQueryResult, useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useEffect, useMemo, useState } from "react";
import { type CallFilters, callsLiveQuery } from "../queries";
import "../locales/lazy/calls";

// How often live mode asks for the newest calls. The browser pauses the timer while the tab is hidden and asks at once
// when it is shown again.
const liveIntervalMs = 10_000;

const newestFirst = (a: Schemas["Call"], b: Schemas["Call"]) =>
  a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1;

// mergeLiveCalls puts the calls a poll found ahead of the loaded ones, newest first as the list is, each once. gap says
// a full poll shared no call with the loaded ones, so more than a page arrived between two polls and the calls between
// are in neither.
export function mergeLiveCalls(loaded: Schemas["Call"][], polled: Schemas["Call"][], pollSize = 50) {
  const known = new Set(loaded.map((c) => c.id));
  const fresh = polled.filter((c) => !known.has(c.id));
  if (fresh.length === 0) return { rows: loaded, gap: false };
  const gap = loaded.length > 0 && polled.length >= pollSize && fresh.length === polled.length;
  return { rows: [...fresh, ...loaded].sort(newestFirst), gap };
}

// useLiveCalls is live mode of the calls list: while it is on, the newest page is asked for on a timer and its new calls
// come in at the top. It can be on only where the list reaches to now, so a window that ends earlier switches it off.
export function useLiveCalls(
  filters: CallFilters,
  calls: UseInfiniteQueryResult<InfiniteData<Schemas["CallList"]>, Error>,
  available: boolean,
) {
  const [on, setOn] = useState(false);
  const live = on && available;
  const poll = useQuery({ ...callsLiveQuery(filters), enabled: live, refetchInterval: liveIntervalMs });
  const loaded = useMemo(() => calls.data?.pages.flatMap((p) => p.data) ?? [], [calls.data]);
  const merged = useMemo(
    () => (live && poll.data ? mergeLiveCalls(loaded, poll.data.data) : { rows: loaded, gap: false }),
    [live, poll.data, loaded],
  );
  const { refetch } = calls;
  const { gap } = merged;
  useEffect(() => {
    if (gap) void refetch();
  }, [gap, refetch]);
  return { on: live, setOn, rows: merged.rows };
}

// The switch above the list.
export function LiveToggle({ t, on, onToggle }: { t: TFunction; on: boolean; onToggle: () => void }) {
  return (
    <ButtonRow>
      <Switch label={t("callsBoard.live.label")} checked={on} onChange={onToggle} />
      <span title={t("callsBoard.live.hint")}>{t("callsBoard.live.label")}</span>
    </ButtonRow>
  );
}
