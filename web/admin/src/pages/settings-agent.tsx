import { type AdminSchemas, ApiError } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { ActionButton } from "@axiom/ui";
import { type UseQueryResult, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentBanner } from "../../../packages/boards/src/ds-admin-agent";
import { agentStatus } from "../agent-status";
import { useClock } from "../announcement-clock";
import operations from "../locales/operations";
import settings from "../locales/settings";
import { CapPoliciesCard } from "../operations-caps-card";
import { CredentialsCard } from "../operations-credentials-card";
import { AgentLimitsRows } from "../operations-limit-rows";
import {
  operationsAgentLimitsQuery,
  operationsCapPoliciesQuery,
  operationsCredentialsQuery,
  operationsPriceEnvelopesQuery,
} from "../operations-queries";
import { useListTime } from "../parts";
import { OptionalView } from "../setting-rows";
import { SiteContentPage } from "../site-content-page";

const StopAgentDialog = lazy(() => import("../operations-exec-dialogs").then((m) => ({ default: m.StopAgentDialog })));

export default function AgentSettings() {
  const { t } = useTranslation();
  return (
    <SiteContentPage
      route="s-agent"
      title={t("shell.nav.agent")}
      scope="platform"
      permission="operations.manage"
      actions={
        <ActionButton asChild>
          <Link to="/approvals">{t("settings.pages.agent.approvals")}</Link>
        </ActionButton>
      }
    >
      {(siteId, currency) => <Sections siteId={siteId} currency={currency} />}
    </SiteContentPage>
  );
}

// A view the page can draw with: read, or missing on a node of the release before (OptionalView).
const settled = (query: UseQueryResult) =>
  query.data !== undefined || (query.error instanceof ApiError && query.error.status === 404);

// The cards above the agent's limits sit in the limits' settings frame, beside its side column, once the limits are read;
// until then, or when they fail, the stop, the credentials and the caps are drawn on their own so they are always there.
function Sections({ siteId, currency }: { siteId: AdminSchemas["SiteId"]; currency: string }) {
  const session = useSession();
  const caps = useQuery(operationsCapPoliciesQuery);
  const limits = useQuery(operationsAgentLimitsQuery);
  const envelopes = useQuery(operationsPriceEnvelopesQuery);
  const top = (
    <>
      {can(session, "operations.manage") ? <StopCard /> : null}
      <CredentialsCard />
      <CapPoliciesCard query={caps} siteId={siteId} currency={currency} />
    </>
  );
  if (settled(limits) && settled(envelopes)) {
    return (
      <AgentLimitsRows
        siteId={siteId}
        limits={limits.data}
        envelope={envelopes.data?.data.find((entry) => entry.site_id === siteId)}
        envelopesKnown={envelopes.data !== undefined}
      >
        {top}
      </AgentLimitsRows>
    );
  }
  return (
    <>
      {top}
      <OptionalView query={limits}>{() => <OptionalView query={envelopes}>{() => null}</OptionalView>}</OptionalView>
    </>
  );
}

// The emergency stop: every credential at once, with the agent's proposals left as they are. It cannot be taken back, so
// the name is typed first and there is no undo.
function StopCard() {
  const { t } = useTranslation();
  const credentials = useInfiniteQuery(operationsCredentialsQuery);
  const rows = credentials.data?.pages.flatMap((page) => page.data);
  const now = useClock(rows?.map((row) => Date.parse(row.expires_at)) ?? []);
  const status = agentStatus(rows, credentials.hasNextPage, now);
  const [open, setOpen] = useState(false);
  const last = useListTime(status.kind === "active" ? status.last : undefined);
  return (
    <>
      <AgentBanner
        on={status.kind === "active"}
        title={t(status.kind === "unknown" ? "operations.limits.stop.title" : `operations.limits.stop.${status.kind}`)}
        actions={
          <ActionButton variant="dan" onClick={() => setOpen(true)}>
            {t("operations.limits.stop.open")}
          </ActionButton>
        }
      >
        {status.kind === "active" ? `${t("operations.limits.stop.last", { at: last.text })} ` : ""}
        {t("operations.limits.stop.description")}
      </AgentBanner>
      {open ? (
        <Suspense fallback={null}>
          <StopAgentDialog onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}

export const messages = {
  zh: { ...operations.zh, ...settings.zh },
  en: { ...operations.en, ...settings.en },
};
