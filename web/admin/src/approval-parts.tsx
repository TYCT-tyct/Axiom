import type { AdminSchemas } from "@axiom/api";
import { Card, Cluster, Id, Stack, Table, Td, Text, useFormat } from "@axiom/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type CapLimit,
  type CapLimits,
  decidable,
  type EnvelopeLimit,
  type EnvelopeLimits,
  minutesLeft,
  targetName,
} from "./approvals";
import { Head, State } from "./parts";

type Approval = AdminSchemas["OperationsApproval"];

// useNow is the time, again every 15 seconds: an approval's minutes left change while the page is open.
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

// ranOutside are the states of an approved operation that ran and is finished outside the approval: a refund the
// channel is sending, or one it reported failed.
const ranOutside = new Set<string>(["executing", "failed"]);

// ApprovalState is where an approval is, in words: one still pending that the server says can no longer be decided is
// past its expiry, though the sweep has not marked it yet; one still open says how long it has left, which matters more
// than the clock time.
export function ApprovalState({ approval, now }: { approval: Approval; now: number }) {
  const { t } = useTranslation();
  if (approval.state === "pending") {
    return decidable(approval) ? (
      <Cluster>
        <State tone="warn">{t("approvals.state.pending")}</State>
        <Text as="span" size="sm" tone="faint">
          {t("approvals.expiresIn", { count: minutesLeft(approval, now) })}
        </Text>
      </Cluster>
    ) : (
      <State tone="neutral">{t("approvals.lapsed")}</State>
    );
  }
  // An approval stands even when its operation then did not run (the target changed): that is not a success. One that
  // ran and is finished by its target later, as a refund the channel sends, is in its operation's own state.
  if (approval.state === "approved" && approval.operation_state !== "succeeded") {
    return ranOutside.has(approval.operation_state) ? (
      <State tone={approval.operation_state === "failed" ? "bad" : "warn"}>
        {t(`approvals.operationState.${approval.operation_state as "executing" | "failed"}`)}
      </State>
    ) : (
      <State tone="warn">{t("approvals.approvedNotRun")}</State>
    );
  }
  return (
    <State tone={approval.state === "approved" ? "good" : "neutral"}>{t(`approvals.state.${approval.state}`)}</State>
  );
}

// Minute is a moment as a list writes it ("11-23 13:41") in the viewer's zone, with the exact time in its title.
export function Minute({ at }: { at: string | undefined }) {
  const format = useFormat();
  if (!at) {
    return "—";
  }
  const date = new Date(at);
  return <span title={format.dateTime(date)}>{format.shortDateTime(date)}</span>;
}

// Target names what an approval acts on as a person knows it, with the ID below to copy; an approval from an older
// node that read no name has the ID alone.
const kinds = ["account", "supplier", "model", "order"] as const;
const isKind = (kind: string): kind is (typeof kinds)[number] => (kinds as readonly string[]).includes(kind);

export function Target({ approval }: { approval: Approval }) {
  const { t } = useTranslation();
  const named = targetName(approval);
  const kind = approval.target.kind;
  return (
    <Stack gap={4}>
      {named ? (
        <Text as="div" medium>
          {named.name}
        </Text>
      ) : null}
      {named?.detail ? (
        <Text as="div" size="sm" tone="muted">
          {named.detail}
        </Text>
      ) : null}
      <Cluster gap={4}>
        <Text as="span" size="sm" tone="faint">
          {isKind(kind) ? t(`approvals.kind.${kind}`) : kind}
        </Text>
        <Id value={approval.target.id} />
      </Cluster>
    </Stack>
  );
}

type Row = { key: string; label: string; values: (ReactNode | undefined)[]; flag?: string };

// Limits is a table of what a proposal was weighed against: a row per limit, its values under the columns after its
// label. A row the proposal does not keep within is marked in words as well as by a bar.
function Limits({
  title,
  intro,
  lead,
  cols,
  rows,
  after,
}: {
  title: string;
  intro: string;
  lead?: string;
  cols: string[];
  rows: Row[];
  after?: ReactNode;
}) {
  return (
    <Stack gap={8}>
      <Card title={title} lede={lead ? `${intro} ${lead}` : intro} layout="flush">
        <Table label={title}>
          <Head cols={cols.map((col, i) => (i === 0 ? col : [col, { align: "end" }]))} />
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                {/* The flag is in words, so a warning is never carried by colour alone. */}
                <Td>
                  <Cluster>
                    {row.label}
                    {row.flag ? <State tone="warn">{row.flag}</State> : null}
                  </Cluster>
                </Td>
                {cols.slice(1).map((col, i) => (
                  <Td key={col} align="end">
                    {row.values[i] ?? "—"}
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {after}
    </Stack>
  );
}

// CapTable shows a transfer's amount against each window of its cap policy, as the server read them when the agent
// asked, and marks the autonomous limits the server says it goes over.
export function CapTable({ cap, over }: { cap: CapLimits; over: Set<CapLimit> }) {
  const { t } = useTranslation();
  const format = useFormat();
  const money = format.exact;
  const flag = (limit: CapLimit) => (over.has(limit) ? t("approvals.cap.over") : undefined);
  return (
    <Limits
      title={t("approvals.cap.title")}
      intro={t("approvals.cap.intro")}
      lead={`${t("approvals.cap.amount")} ${money(cap.amount)}${cap.rev === undefined ? "" : ` · ${t("approvals.cap.rev", { rev: cap.rev })}`}`}
      cols={[t("approvals.cap.window"), t("approvals.cap.used"), t("approvals.cap.max"), t("approvals.cap.hard")]}
      rows={[
        {
          key: "single",
          label: t("approvals.cap.single"),
          values: [undefined, money(cap.single.max), money(cap.single.hard)],
          flag: flag("single"),
        },
        {
          key: "daily",
          label: t("approvals.cap.daily"),
          values: [money(cap.daily.used), money(cap.daily.max), money(cap.daily.hard)],
          flag: flag("daily"),
        },
        {
          key: "weekly",
          label: t("approvals.cap.weekly"),
          values: [money(cap.weekly.used), money(cap.weekly.max), money(cap.weekly.hard)],
          flag: flag("weekly"),
        },
        {
          key: "objectDaily",
          label: t("approvals.cap.objectDaily"),
          values: [money(cap.objectDaily.used), money(cap.objectDaily.max)],
          flag: flag("objectDaily"),
        },
        {
          key: "count",
          label: t("approvals.cap.count"),
          values: [format.number(cap.count.used), format.number(cap.count.max)],
          flag: flag("count"),
        },
      ]}
      after={cap.paused ? <Text tone="warn">{t("approvals.cap.paused")}</Text> : null}
    />
  );
}

export const percentOf = (decimal: (text: string) => string) => (bps: number) => `${decimal((bps / 100).toString())}%`;

// EnvelopeTable shows a sale price's move and margin against the site's envelope, and marks what the server says the
// envelope does not cover: a limit it goes over, and one it cannot check because the move or the cost is unknown.
export function EnvelopeTable({ envelope, over }: { envelope: EnvelopeLimits; over: Set<EnvelopeLimit> }) {
  const { t } = useTranslation();
  const format = useFormat();
  const percent = percentOf(format.decimal);
  const flag = (limit: EnvelopeLimit) => (over.has(limit) ? t(`approvals.envelope.flag.${limit}`) : undefined);
  return (
    <Limits
      title={t("approvals.envelope.title")}
      intro={t("approvals.envelope.intro")}
      lead={envelope.rev === undefined ? undefined : t("approvals.envelope.rev", { rev: envelope.rev })}
      cols={[t("approvals.envelope.item"), t("approvals.envelope.value"), t("approvals.envelope.limit")]}
      rows={[
        {
          key: "change",
          label: t("approvals.envelope.change"),
          values: [envelope.change === null ? t("approvals.envelope.unmeasured") : percent(envelope.change)],
          flag: flag("unmeasured"),
        },
        {
          key: "margin",
          label: t("approvals.envelope.margin"),
          values: [
            envelope.margin === null ? t("approvals.envelope.unknownCost") : percent(envelope.margin),
            t("approvals.envelope.atLeast", { value: percent(envelope.minMargin) }),
          ],
          flag: flag("unknownCost") ?? flag("margin"),
        },
        {
          key: "modelChange",
          label: t("approvals.envelope.modelChange"),
          values: [percent(envelope.modelChange.used), percent(envelope.modelChange.max)],
          flag: flag("modelChange"),
        },
        {
          key: "changes",
          label: t("approvals.envelope.changes"),
          values: [format.number(envelope.changes.used), format.number(envelope.changes.max)],
          flag: flag("changes"),
        },
        {
          key: "models",
          label: t("approvals.envelope.models"),
          values: [format.number(envelope.models.used), format.number(envelope.models.max)],
          flag: flag("models"),
        },
      ]}
      after={envelope.movedToday ? <Text tone="faint">{t("approvals.envelope.movedToday")}</Text> : null}
    />
  );
}
