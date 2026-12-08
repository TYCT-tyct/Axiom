import type { AdminSchemas } from "@axiom/api";
import { DrawerSection } from "@axiom/boards/ds";
import {
  ActionButton,
  Card,
  Cluster,
  DiffRows,
  List,
  ListItem,
  SidePanel,
  Stack,
  Text,
  TextLink,
  useFormat,
} from "@axiom/ui";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { Decision } from "./approval-decision";
import { diffOf, limitLine } from "./approval-diff";
import { Minute } from "./approval-parts";
import { whyLines } from "./approval-why";
import { capOf, decidable, type Level, levelOf, minutesLeft, record, targetName } from "./approvals";

type Approval = AdminSchemas["OperationsApproval"];
type Format = ReturnType<typeof useFormat>;

// What a proposal is called wherever it is listed: what it acts on, with the amount when it moves one.
export function proposalTitle(t: TFunction, format: Format, approval: Approval) {
  const name = targetName(approval)?.name ?? approval.target.id.slice(0, 8);
  const summary = record(approval.summary);
  const grant =
    approval.tool === "credit_grant" &&
    summary &&
    typeof summary.amount === "string" &&
    /^\d+$/.test(summary.amount) &&
    typeof summary.currency === "string"
      ? { amount: summary.amount, currency: summary.currency }
      : undefined;
  const amount = grant ?? capOf(approval.summary)?.amount;
  return amount ? t("approvals.board.titleAmount", { target: name, amount: format.money(amount) }) : name;
}

const levelTones: Record<Level, "muted" | "warn" | "bad"> = { low: "muted", medium: "warn", high: "bad" };

// The class of a proposal and how risky it is, as small words: medium in yellow, high in red (the design's 类型和风险).
export function KindLevel({ approval }: { approval: Approval }) {
  const { t } = useTranslation();
  const level = levelOf(approval);
  return (
    <Cluster gap={4}>
      <Text as="span" size="sm" tone="muted">
        {t(`approvals.risk.${approval.risk}`)}
      </Text>
      <Text as="span" size="sm" tone={levelTones[level]}>
        {t("approvals.board.levelAfter", { level: t(`approvals.board.level.${level}`) })}
      </Text>
    </Cluster>
  );
}

// Who asked, when, and how long is left, under the title of an open proposal.
function Meta({ approval, now }: { approval: Approval; now: number }) {
  const { t } = useTranslation();
  const open = decidable(approval);
  return (
    <Cluster gap={12}>
      <KindLevel approval={approval} />
      <Text as="span" size="sm" tone="faint">
        {open ? t("approvals.expiresIn", { count: minutesLeft(approval, now) }) : t("approvals.lapsed")}
      </Text>
      <Text as="span" size="sm" tone="faint">
        {t("approvals.board.proposer")}
      </Text>
      <Text as="span" size="sm" tone="faint">
        <Minute at={approval.requested_at} /> {t("approvals.board.asked")}
      </Text>
      <TextLink>
        <Link to="/approvals/$approvalId" params={{ approvalId: approval.id }}>
          {t("approvals.board.detail")}
        </Link>
      </TextLink>
    </Cluster>
  );
}

// The agent's own words, as plain text, and under them the grounds the server gives for needing a person.
function Why({ approval }: { approval: Approval }) {
  const { t } = useTranslation();
  const format = useFormat();
  const grounds = whyLines(t, format, approval) ?? [];
  return (
    <>
      <Text breaks>{approval.agent_reason}</Text>
      {grounds.length > 0 ? (
        <List>
          {grounds.map((line) => (
            <ListItem key={line}>{line}</ListItem>
          ))}
        </List>
      ) : null}
    </>
  );
}

// What an open proposal says, from what the server read of its target: why, what it changes, and how far its limits allow.
function ProposalBody({ approval, now }: { approval: Approval; now: number }) {
  const { t } = useTranslation();
  const format = useFormat();
  const rows = diffOf(t, format, approval);
  const limit = limitLine(t, format, approval);
  return (
    <Stack gap={16}>
      <Meta approval={approval} now={now} />
      <DrawerSection title={t("approvals.board.section.why")}>
        <Why approval={approval} />
      </DrawerSection>
      {rows.length > 0 ? (
        <DrawerSection title={t("approvals.board.section.change")}>
          <DiffRows rows={rows} />
        </DrawerSection>
      ) : null}
      {limit ? (
        <DrawerSection title={t("approvals.board.section.effect")}>
          <Text size="sm" tone="faint">
            {limit}
          </Text>
        </DrawerSection>
      ) : null}
      {decidable(approval) ? null : <Text tone="muted">{t("approvals.board.lapsedNote")}</Text>}
    </Stack>
  );
}

// The two ways to decide it. Nothing here changes what is approved: the amount stays what the agent asked.
function ProposalActions({ approval, onDecide }: { approval: Approval; onDecide: (kind: Decision) => void }) {
  const { t } = useTranslation();
  const open = decidable(approval);
  return (
    <>
      <ActionButton variant="gho" disabled={!open} onClick={() => onDecide("reject")}>
        {t("approvals.reject")}
      </ActionButton>
      <ActionButton variant="pri" disabled={!open} onClick={() => onDecide("approve")}>
        {t("approvals.approve")}
      </ActionButton>
    </>
  );
}

// The open proposal: a card beside the queue on a wide window, a drawer over it on a tablet or phone, both with the same
// body and the same two buttons.
export function OpenProposal({
  approval,
  now,
  drawer = false,
  onClose,
  onDecide,
}: {
  approval: Approval;
  now: number;
  drawer?: boolean;
  onClose?: () => void;
  onDecide: (kind: Decision) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const title = proposalTitle(t, format, approval);
  const actions = <ProposalActions approval={approval} onDecide={onDecide} />;
  if (drawer) {
    return (
      <SidePanel
        drawer
        wide
        title={title}
        subtitle={t("approvals.board.queue.detailLabel")}
        onClose={() => onClose?.()}
        footer={actions}
      >
        <ProposalBody approval={approval} now={now} />
      </SidePanel>
    );
  }
  return (
    <Card title={title}>
      <Stack gap={16}>
        <ProposalBody approval={approval} now={now} />
        <Cluster justify="end">{actions}</Cluster>
      </Stack>
    </Card>
  );
}
