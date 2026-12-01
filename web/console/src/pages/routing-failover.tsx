import { ApiError, consoleApi, type Schemas, unwrap } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { Button, Cluster, Text } from "@axiom/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { routingFailoverQuery } from "../queries";
import "../locales/lazy/routing";

type Failover = Schemas["RoutingFailover"];
type Update = Schemas["RoutingFailoverUpdate"];

// The timeouts the design offers, in its order (docs/domains/routing.md「账户的失败换线路」).
const TIMEOUTS = [5, 8, 15] as const;

// What the last write said, for the line under the card.
type Note = "saved" | "saveFailed" | "stale" | null;

// useFailover is the board's failover card driven by the account's setting: the switch and the timeout change one item
// each and save at once, at the version the page read, as the account's default preset does (docs/frontend.md「写入策略」).
// A change made elsewhere meanwhile is refused (stale_revision); the page then loads the setting as it now is and asks
// for the change again rather than overwrite it. While a write is out, or the setting is not read, or the session may
// not change keys, both controls are locked.
export function useFailover(view: boolean) {
  const manage = can(useSession(), "api_keys.manage");
  const queryClient = useQueryClient();
  const read = useQuery({ ...routingFailoverQuery, enabled: view });
  const [note, setNote] = useState<Note>(null);
  const save = useMutation({
    mutationFn: (body: Update) => unwrap(consoleApi.PUT("/api/console/v1/routing-failover", { body })),
    onMutate: () => setNote(null),
    onSuccess: (saved) => {
      queryClient.setQueryData(routingFailoverQuery.queryKey, saved);
      setNote("saved");
    },
    onError: (error) => {
      const stale = error instanceof ApiError && error.code === "stale_revision";
      setNote(stale ? "stale" : "saveFailed");
      if (stale) {
        void queryClient.invalidateQueries({ queryKey: routingFailoverQuery.queryKey });
      }
    },
  });
  const current = read.data;
  const locked = !manage || current === undefined || save.isPending;
  const write = (change: Partial<Pick<Update, "fallbacks" | "timeout_seconds">>) => {
    if (current === undefined || locked) {
      return;
    }
    save.mutate({
      fallbacks: current.fallbacks,
      timeout_seconds: current.timeout_seconds ?? null,
      version: current.version,
      ...change,
    });
  };
  return { read, note, values: boardValues(current, locked, write) };
}

// boardValues are the card's holes: the switch's state and press, and the timeout's segment, whose marker hides when
// the account leaves the platform's wait (or set a value the design does not offer, which only the API can).
function boardValues(
  current: Failover | undefined,
  locked: boolean,
  write: (change: Partial<Pick<Update, "fallbacks" | "timeout_seconds">>) => void,
) {
  const fallbacks = current?.fallbacks ?? true;
  const chosen = TIMEOUTS.findIndex((seconds) => seconds === current?.timeout_seconds);
  const values: Record<string, unknown> = {
    t_rt_fb2: fallbacks ? "on" : "",
    tf_rt_fb2: () => write({ fallbacks: !fallbacks }),
    fallbacks,
    locked,
    si_rt_to2: Math.max(chosen, 0),
    unset: chosen < 0 ? "true" : "false",
  };
  TIMEOUTS.forEach((seconds, i) => {
    values[`s_rt_to2_${i}`] = i === chosen ? "on" : "";
    values[`sf_rt_to2_${i}`] = () => write({ timeout_seconds: seconds });
  });
  return values;
}

// FailoverNotes are the lines under the board for the card: reading, a read that failed with a retry, a timeout the
// account has not chosen or chose outside the design's three, and what the last write did.
export function FailoverNotes({ failover }: { failover: ReturnType<typeof useFailover> }) {
  const { t } = useTranslation();
  const { read, note } = failover;
  if (read.isError) {
    return (
      <Cluster gap={8}>
        <Text tone="muted">{t("routingFailover.failed")}</Text>
        <Button size="sm" onClick={() => void read.refetch()}>
          {t("routingFailover.retry")}
        </Button>
      </Cluster>
    );
  }
  if (read.data === undefined) {
    return read.isFetching ? <Text tone="muted">{t("routingFailover.loading")}</Text> : null;
  }
  const custom = read.data.timeout_seconds;
  return (
    <>
      {custom === undefined ? <Text tone="muted">{t("routingFailover.unset")}</Text> : null}
      {custom !== undefined && !TIMEOUTS.some((seconds) => seconds === custom) ? (
        <Text tone="muted">{t("routingFailover.custom", { seconds: custom })}</Text>
      ) : null}
      {note ? <p role="status">{t(`routingFailover.${note}`)}</p> : null}
    </>
  );
}
