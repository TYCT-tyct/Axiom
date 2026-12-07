import { ActionButton, Loading, placeholderText, StatusDot, useFormat } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { agentStatus } from "./agent-status";
import { useNow } from "./approval-parts";
import { operationsCredentialsQuery } from "./operations-queries";

// The operations agent's state, at the right of the approvals' segments (the design's 审批 head): what its credentials say,
// and a press leads to its settings. It says nothing it does not know: while the credentials are read it is a
// placeholder, when they cannot be read it says so, and with more of them than were read it is only the way to the settings.
export function AgentState() {
  const { t } = useTranslation();
  const format = useFormat();
  const now = useNow();
  const query = useInfiniteQuery(operationsCredentialsQuery);
  return (
    <ActionButton asChild size="sm" variant="gho">
      <Link to="/settings/agent">
        <Loading pending={query.isPending} skeleton={<StatusDot tone="neutral">{placeholderText(30)}</StatusDot>}>
          {() => {
            if (query.data === undefined) {
              return <StatusDot tone="warn">{t("approvals.board.agentState.failed")}</StatusDot>;
            }
            const status = agentStatus(
              query.data.pages.flatMap((page) => page.data),
              query.hasNextPage,
              now,
            );
            if (status.kind === "unknown") return t("approvals.board.agent");
            if (status.kind === "none") {
              return <StatusDot tone="neutral">{t("approvals.board.agentState.none")}</StatusDot>;
            }
            return status.last ? (
              <StatusDot>
                {t("approvals.board.agentState.active", { at: format.dateTimeMinute(new Date(status.last)) })}
              </StatusDot>
            ) : (
              <StatusDot tone="neutral">{t("approvals.board.agentState.neverUsed")}</StatusDot>
            );
          }}
        </Loading>
      </Link>
    </ActionButton>
  );
}
