import { Disclosure, Field } from "@axiom/ui";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { FilterBar, text, toInstant, toLocalInput } from "./parts";

export type AuditFilters = {
  since?: string;
  until?: string;
  action?: string;
  module?: string;
  actor_kind?: string;
  actor_id?: string;
  target_kind?: string;
  target_id?: string;
  account_id?: string;
  site_id?: string;
  request_id?: string;
};

// The log's exact conditions, folded under 更多条件: unlike the box over the list, which narrows what is loaded, these are
// asked of the server and live in the address, so a link from another page opens the fold with them filled in.
export function AuditExactFilters({ filters }: { filters: AuditFilters }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Disclosure summary={t("audit.more")} open={Object.values(filters).some(Boolean) || undefined}>
      <FilterBar
        values={filters}
        onApply={(values) =>
          navigate({
            to: "/audit",
            search: {
              since: toInstant(values.since),
              until: toInstant(values.until),
              action: text(values.action),
              module: text(values.module),
              actor_kind: text(values.actor_kind),
              actor_id: text(values.actor_id),
              target_kind: text(values.target_kind),
              target_id: text(values.target_id),
              account_id: text(values.account_id),
              site_id: text(values.site_id),
              request_id: text(values.request_id),
            },
          })
        }
      >
        <Field
          label={t("audit.filters.since")}
          name="since"
          type="datetime-local"
          defaultValue={toLocalInput(filters.since)}
        />
        <Field
          label={t("audit.filters.until")}
          name="until"
          type="datetime-local"
          defaultValue={toLocalInput(filters.until)}
        />
        <Field label={t("audit.filters.action")} name="action" defaultValue={filters.action} maxLength={200} />
        <Field label={t("audit.filters.module")} name="module" defaultValue={filters.module} maxLength={200} />
        <Field
          label={t("audit.filters.actorKind")}
          name="actor_kind"
          defaultValue={filters.actor_kind}
          maxLength={200}
        />
        <Field label={t("audit.filters.actor")} name="actor_id" defaultValue={filters.actor_id} maxLength={200} />
        <Field
          label={t("audit.filters.targetKind")}
          name="target_kind"
          defaultValue={filters.target_kind}
          maxLength={200}
        />
        <Field label={t("audit.filters.target")} name="target_id" defaultValue={filters.target_id} maxLength={200} />
        <Field label={t("audit.filters.account")} name="account_id" defaultValue={filters.account_id} />
        <Field label={t("audit.filters.site")} name="site_id" defaultValue={filters.site_id} />
        <Field label={t("audit.filters.request")} name="request_id" defaultValue={filters.request_id} />
      </FilterBar>
    </Disclosure>
  );
}
