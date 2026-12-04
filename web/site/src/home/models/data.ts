import { consoleApi, type Schemas, unwrap } from "@axiom/api";
import { useEffect, useMemo, useState } from "react";
import type { Visitor } from "../public-session";
import { buildCatalog, type Catalog } from "./catalog";

// The models pages' reads. Each is one call per page and per choice (a window, a model), dropped when the page moves
// on, in the shape DataState takes; a retry asks again.
export type Query<T> = {
  status: "pending" | "error" | "success";
  data: T | undefined;
  error: unknown;
  errorUpdatedAt: number;
  refetch: () => void;
};

export function useCall<T>(call: ((signal: AbortSignal) => Promise<T>) | null, deps: readonly unknown[]): Query<T> {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Omit<Query<T>, "refetch">>({
    status: "pending",
    data: undefined,
    error: null,
    errorUpdatedAt: 0,
  });
  useEffect(() => {
    if (!call) return;
    const control = new AbortController();
    setState((previous) => ({ ...previous, status: "pending", error: null }));
    call(control.signal).then(
      (data) => control.signal.aborted || setState({ status: "success", data, error: null, errorUpdatedAt: 0 }),
      (error: unknown) =>
        control.signal.aborted || setState({ status: "error", data: undefined, error, errorUpdatedAt: Date.now() }),
    );
    return () => control.abort();
  }, [...deps, attempt]);
  return useMemo(() => ({ ...state, refetch: () => setAttempt((n) => n + 1) }), [state]);
}

const optional = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => value,
    // a statistic that cannot be read leaves its figures「—」; the models are still listed
    () => undefined,
  );

// useCatalog reads the models, Axiom's numbers on them and, for a member, the month's spend, and joins them. The list
// depends only on the models: a failed statistics or spend call leaves those figures out rather than the page.
export function useCatalog(visitor: Visitor) {
  const member = visitor.status === "member";
  return useCall<{ catalog: Catalog; stats?: Schemas["ModelStatsList"] }>(
    visitor.status === "pending"
      ? null
      : async (signal) => {
          const [models, stats, spend] = await Promise.all([
            unwrap(consoleApi.GET("/api/console/v1/models", { signal })),
            optional(unwrap(consoleApi.GET("/api/console/v1/models/stats", { signal }))),
            member ? optional(unwrap(consoleApi.GET("/api/console/v1/models/spend", { signal }))) : undefined,
          ]);
          return { catalog: buildCatalog(models.data, stats?.data, spend?.data), stats };
        },
    [visitor.status],
  );
}

const pathOf = (id: string) => {
  const [author = "", name = ""] = id.split("/");
  return { path: { author, name } };
};

export function useModelStats(id: string) {
  return useCall(
    (signal) =>
      optional(unwrap(consoleApi.GET("/api/console/v1/models/{author}/{name}/stats", { params: pathOf(id), signal }))),
    [id],
  );
}

export type SpeedWindow = "24h" | "7d" | "30d";

export function useModelSpeed(id: string, window: SpeedWindow) {
  return useCall(
    (signal) =>
      unwrap(
        consoleApi.GET("/api/console/v1/models/{author}/{name}/speed", {
          params: { ...pathOf(id), query: { window } },
          signal,
        }),
      ),
    [id, window],
  );
}

export function usePriceChanges(id: string) {
  return useCall(
    (signal) =>
      optional(
        unwrap(consoleApi.GET("/api/console/v1/models/{author}/{name}/price-changes", { params: pathOf(id), signal })),
      ),
    [id],
  );
}

export function useLines() {
  return useCall((signal) => optional(unwrap(consoleApi.GET("/api/console/v1/lines", { signal }))), []);
}
