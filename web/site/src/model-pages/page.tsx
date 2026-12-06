import { consoleApi, unwrap } from "@axiom/api";
import { arrivedWhole } from "@axiom/fx";
import { BoardFoot, BoardNote, DataState, LinkButton, ModelsBoard, MoreButton, useFormat } from "@axiom/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type FeedbackAsk, FeedbackForm } from "../home/feedback";
import { Placeholder } from "../home/models/loading";
import { SiteShell } from "../home/models-frame";
import type { Line, Model, Stats } from "./data";

// What the models pages share: their frame, how they ask for data, where a model links to, and how their numbers read.

export type Query<T> = {
  status: "pending" | "error" | "success";
  data: T | undefined;
  error: unknown;
  errorUpdatedAt: number;
  refetch: () => void;
};

// useLoad asks once for the page's data, again on refetch; an answer that arrives after the page moved on is dropped.
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key = ""): Query<T> {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Omit<Query<T>, "refetch">>({
    status: "pending",
    data: undefined,
    error: null,
    errorUpdatedAt: 0,
  });
  useEffect(() => {
    const call = new AbortController();
    setState((was) => ({ ...was, status: "pending" }));
    load(call.signal).then(
      (data) => !call.signal.aborted && setState({ status: "success", data, error: null, errorUpdatedAt: 0 }),
      (error: unknown) =>
        !call.signal.aborted && setState({ status: "error", data: undefined, error, errorUpdatedAt: Date.now() }),
    );
    return () => call.abort();
  }, [attempt, key]);
  return { ...state, refetch: () => setAttempt((n) => n + 1) };
}

export type Catalog = { models: Model[]; stats: Stats[]; through: string; total?: number };

export async function loadCatalog(signal: AbortSignal): Promise<Catalog> {
  const [models, stats] = await Promise.all([
    unwrap(consoleApi.GET("/api/console/v1/models", { signal })),
    unwrap(consoleApi.GET("/api/console/v1/models/stats", { signal })),
  ]);
  return { models: models.data, stats: stats.data, through: stats.through, total: stats.total_tokens_week };
}

export async function loadLines(signal: AbortSignal): Promise<Line[]> {
  return (await unwrap(consoleApi.GET("/api/console/v1/lines", { signal }))).data;
}

export type From = "lines" | "discover" | "compare" | "rank" | "speed" | "evals";

// A model's page, told which page the visitor came from so its back link returns there.
export const modelHref = (id: string, from: From) => `/models/${id}?from=${from}`;

// BoardFrame is a models page in the website's frame: its title and lede, its content in the four states (a skeleton
// while loading), and the
// feedback line at its end, which opens the site's feedback form (the form sends the page's path with it) and carries
// the copyright and the credit for the Chinese font, so the frame adds no footer of its own (but for a failed read, whose
// page has no such line).
export function BoardFrame<T>({
  title,
  lede,
  actions,
  side,
  nearSide,
  query,
  skeleton,
  children,
}: {
  title: string;
  lede: string;
  actions?: ReactNode;
  side?: ReactNode;
  nearSide?: ReactNode;
  query: Query<T>;
  // the page's body drawn with the shape of an answer, for while the answer is on its way
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState<FeedbackAsk | null>(null);
  useEffect(() => arrivedWhole(), []);
  const frame = (content: ReactNode) => (
    <ModelsBoard
      title={title}
      lede={lede}
      actions={actions}
      side={side}
      nearSide={nearSide}
      foot={
        <BoardFoot end={t("modelPages.copyright")}>
          {t("modelPages.foot")}{" "}
          <LinkButton onClick={() => setAsk({ kind: "data" })}>{t("modelPages.tell")}</LinkButton>
        </BoardFoot>
      }
    >
      {content}
    </ModelsBoard>
  );
  // The whole page is the read's: while it is on its way the page is its skeleton (title, lede, filters and actions are
  // figures and words of an answer not yet in), and when it fails the error is the page, its one h1.
  return (
    <SiteShell footer={query.status === "error"}>
      <DataState query={query} page skeleton={<Placeholder>{frame(skeleton)}</Placeholder>}>
        {(data) => frame(children(data))}
      </DataState>
      <FeedbackForm ask={ask} onClose={() => setAsk(null)} />
    </SiteShell>
  );
}

// The numbers of the models pages: tokens in the language's large units, times in seconds, US-dollar prices as the
// vendors publish them.
export function useBoardFormat() {
  const { t } = useTranslation();
  const format = useFormat();
  // the rollups count whole UTC days, so a day is named as UTC has it
  const utc = useFormat("UTC");
  const usd = (value: number) =>
    value === 0
      ? t("modelPages.free")
      : t("modelPages.usd", { value: value >= 1 ? +value.toFixed(2) : +value.toPrecision(3) });
  return {
    tokens: (value: number) => format.compact(value),
    seconds: (ms: number) => t("modelPages.seconds", { value: (ms / 1000).toFixed(ms < 10_000 ? 2 : 1) }),
    speed: (value: number) => t("modelPages.perSecond", { value: Math.round(value) }),
    share: (ratio: number) => t("modelPages.share", { value: (ratio * 100).toFixed(1) }),
    usd,
    day: (day: string) => utc.dayFull(new Date(`${day}T00:00:00Z`)),
    count: (value: number) => format.compact(value),
    uptime: (counted: number, failed: number) =>
      t("modelPages.share", { value: (((counted - failed) / counted) * 100).toFixed(2) }),
  };
}

// TopList shows the first rows of a ranking with a button for the rest, or says there is nothing to rank yet.
export function TopList({
  total,
  first,
  empty,
  children,
}: {
  total: number;
  first: number;
  empty: string;
  children: (limit: number) => ReactNode;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  if (!total) return <BoardNote>{empty}</BoardNote>;
  return (
    <>
      {children(all ? total : first)}
      {total > first ? (
        <MoreButton onClick={() => setAll(!all)}>
          {all ? t("modelPages.showTop", { count: first }) : t("modelPages.showAll", { count: total })}
        </MoreButton>
      ) : null}
    </>
  );
}

export const makerOf = (model: Model) => model.author_name ?? model.author;
