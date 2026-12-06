import { type AdminSchemas, ApiError } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { DrawerFacts } from "@axiom/boards/ds";
import { ActionButton, Card, DataState, EmptyState, Grid, SegmentedControl, Text, useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDuration } from "../durations";
import { NewButton, State } from "../parts";
import { accountQuery } from "../queries";
import { SubscriptionPlanDialog } from "../subscription-plan-dialog";
import { subscriptionPlansQuery, subscriptionSummaryQuery } from "../subscription-queries";
import s from "./plans-tab.module.css";

type Plan = AdminSchemas["SubscriptionPlan"];

// The plans tab: one card per plan, with what it costs, what each window gives, how many accounts hold it and what share of
// all active subscriptions that is. The holders and shares are the summary's, so a session without sites.manage, or a node
// without the summary yet (501), sees the cards without them. A plan is made and edited by pricing.manage, against the
// revision it was read at (the existing dialog).
export function PlansTab() {
  const { t } = useTranslation();
  const session = useSession();
  const { include_inactive } = useSearch({ strict: false }) as { include_inactive?: boolean };
  const all = Boolean(include_inactive);
  const plans = useQuery(subscriptionPlansQuery(all));
  const summary = useQuery({ ...subscriptionSummaryQuery, enabled: can(session, "sites.manage") });
  const owner = useQuery(accountQuery(session.account));
  const manage = can(session, "pricing.manage");
  const [editing, setEditing] = useState<string>();
  const current = plans.data?.data.find((plan) => plan.id === editing);
  const currency = owner.data?.balance.balance.currency ?? current?.price.currency ?? "USD";
  const shares = new Map((summary.data?.plans ?? []).map((plan) => [plan.plan_id, plan]));
  if (plans.error instanceof ApiError && plans.error.status === 404) {
    return (
      <Card title={t("subscriptions.unavailableTitle")}>
        <Text tone="muted">{t("subscriptions.unavailableBody")}</Text>
      </Card>
    );
  }
  return (
    <>
      <DataState
        query={plans}
        isEmpty={(data) => data.data.length === 0}
        empty={<EmptyState title={t("subscriptions.empty.title")}>{t("subscriptions.empty.body")}</EmptyState>}
      >
        {(data) => (
          <Grid columns="1:1:1">
            {data.data.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                share={shares.get(plan.id) ?? (summary.data ? { plan_id: plan.id, active: 0, share_bp: 0 } : undefined)}
                onEdit={manage ? () => setEditing(plan.id) : undefined}
              />
            ))}
          </Grid>
        )}
      </DataState>
      <PlanDialog current={current} currency={currency} onClose={() => setEditing(undefined)} />
    </>
  );
}

// Which plans are listed, the ones on sale or every one: beside the page's button, so the cards start where the design's do.
export function PlanFilter() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { include_inactive } = useSearch({ strict: false }) as { include_inactive?: boolean };
  return (
    <SegmentedControl
      label={t("subscriptions.col.state")}
      value={include_inactive ? "all" : "active"}
      options={[
        { value: "active", label: t("subscriptions.activeOnly") },
        { value: "all", label: t("subscriptions.includeInactive") },
      ]}
      onChange={(value) =>
        void navigate({ to: "/subscriptions/plans", search: { include_inactive: value === "all" ? true : undefined } })
      }
    />
  );
}

// The button over the page that makes a plan (the design's 新建套餐), for a session that may change pricing.
export function NewPlanButton() {
  const { t } = useTranslation();
  const owner = useQuery(accountQuery(useSession().account));
  return (
    <NewButton permission="pricing.manage" label={t("subscriptions.new")}>
      {(close) => <SubscriptionPlanDialog currency={owner.data?.balance.balance.currency ?? "USD"} onClose={close} />}
    </NewButton>
  );
}

// The dialog to edit a plan, which takes its revision from the plan as it was read.
function PlanDialog({
  current,
  currency,
  onClose,
}: {
  current: Plan | undefined;
  currency: string;
  onClose: () => void;
}) {
  return current ? (
    <SubscriptionPlanDialog key={current.id} plan={current} currency={currency} onClose={onClose} />
  ) : null;
}

// A price as the design's big figure (adBig): the currency's sign and the cents small beside the whole units.
function Price({ text }: { text: string }) {
  const [, sign = "", whole = text, cents = ""] = text.match(/^([^\d]*)([\d,]+)(\.\d+)?$/) ?? [];
  return (
    <b className={s.price}>
      <small>{sign}</small>
      {whole}
      <small>{cents}</small>
    </b>
  );
}

const day = 86_400;

// What share of all active subscriptions a plan holds: a bar as wide as the card, the percentage under its end.
function ShareBar({ share }: { share: AdminSchemas["SubscriptionPlanShare"] }) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <div className={s.share}>
      <span
        className={s.bar}
        role="progressbar"
        aria-label={t("subscriptions.plan.share")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share.share_bp / 100}
      >
        <i style={{ width: `${share.share_bp / 100}%` }} />
      </span>
      <Text size="sm" tone="muted" numeric>
        {t("subscriptions.plan.shareOf", { percent: format.number(Math.round(share.share_bp / 100)) })}
      </Text>
    </div>
  );
}

function PlanCard({
  plan,
  share,
  onEdit,
}: {
  plan: Plan;
  share: AdminSchemas["SubscriptionPlanShare"] | undefined;
  onEdit: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const duration = useDuration();
  const term =
    plan.term_seconds % day === 0
      ? t("subscriptions.plan.days", { count: plan.term_seconds / day })
      : duration(plan.term_seconds);
  return (
    <Card
      title={plan.name}
      lede={t("subscriptions.plan.lasts", { span: term })}
      actions={
        <State tone={plan.active ? "good" : "neutral"}>
          {plan.active ? t("subscriptions.active") : t("subscriptions.inactive")}
        </State>
      }
    >
      <Price text={format.money(plan.price)} />
      <DrawerFacts
        rows={[
          [
            plan.window_seconds === day
              ? t("subscriptions.plan.quotaDaily")
              : t("subscriptions.plan.quotaEvery", { span: duration(plan.window_seconds) }),
            format.money({ amount: plan.quota, currency: plan.price.currency }),
          ],
          ...(share
            ? [
                [
                  t("subscriptions.plan.holders"),
                  share.active > 0 ? (
                    t("subscriptions.plan.accounts", { count: share.active })
                  ) : (
                    <Text tone="muted">{t("subscriptions.plan.nobody")}</Text>
                  ),
                ] as const,
              ]
            : []),
        ]}
      />
      {share ? <ShareBar share={share} /> : null}
      {onEdit ? (
        <div className={s.foot}>
          <ActionButton aria-label={t("subscriptions.editNamed", { name: plan.name })} onClick={onEdit}>
            {t("subscriptions.edit")}
          </ActionButton>
        </div>
      ) : null}
    </Card>
  );
}
