import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, DataTable } from "@axiom/boards/ds";
import { DataState, EmptyState, Switch } from "@axiom/ui";
import { usePrefetchQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Code, ListTime } from "../parts";
import { listedModelsQuery, rulesQuery, tiersQuery } from "../queries";
import { MethodSummary } from "./describe";
import { PreviewPanel } from "./preview-panel";
import { RuleDialog, RuleEnabledDialog } from "./rule-dialog";

type Rule = AdminSchemas["PricingRule"];

// What is being edited is the rule with this ID as the page has it now, so a change made elsewhere shows; a new rule has
// none.
export const newRule = "new";

// RulesTab is how a sale price is made from the reference price (adPg_pricing's rules tab): the rules, the one that
// names the most specific target winning, and, from the page's 预览售价, a preview of what the stored rules sell the
// listed models for.
export function RulesTab({
  editing,
  onEdit,
  previewing,
  onPreviewClose,
}: {
  editing: string | null;
  onEdit: (id: string | null) => void;
  previewing: boolean;
  onPreviewClose: () => void;
}) {
  const { t } = useTranslation();
  const rules = useQuery(rulesQuery);
  // The preview's lists are asked for with the rules, so the dialog does not wait a round of its own; so are the tiers
  // an audience is named by.
  usePrefetchQuery(listedModelsQuery);
  usePrefetchQuery(tiersQuery());
  const manage = can(useSession(), "pricing.manage");
  const current = rules.data?.data.find((rule) => rule.id === editing);
  const [switching, setSwitching] = useState<string>();
  const switched = rules.data?.data.find((rule) => rule.id === switching);
  return (
    <>
      <AdminCard layout="table">
        <DataState
          query={rules}
          isEmpty={(data) => data.data.length === 0}
          empty={<EmptyState title={t("pricing.empty.title")}>{t("pricing.empty.body")}</EmptyState>}
        >
          {(data) => (
            <RulesTable
              rules={data.data}
              onEdit={manage ? (rule) => onEdit(rule.id) : undefined}
              onSwitch={manage ? (rule) => setSwitching(rule.id) : undefined}
            />
          )}
        </DataState>
      </AdminCard>
      {previewing ? <PreviewPanel onClose={onPreviewClose} /> : null}
      {editing ? <RuleDialog rule={current} onClose={() => onEdit(null)} /> : null}
      {switched ? <RuleEnabledDialog rule={switched} onClose={() => setSwitching(undefined)} /> : null}
    </>
  );
}

function RulesTable({
  rules,
  onEdit,
  onSwitch,
}: {
  rules: Rule[];
  onEdit: ((rule: Rule) => void) | undefined;
  onSwitch: ((rule: Rule) => void) | undefined;
}) {
  const { t } = useTranslation();
  return (
    <DataTable
      fixed
      label={t("pricing.rules.title")}
      rows={rules}
      rowKey={(rule) => rule.id}
      onOpen={onEdit}
      dim={(rule) => !rule.enabled}
      columns={[
        {
          key: "target",
          from: "sm",
          width: 240,
          header: t("pricing.rules.target"),
          cell: (rule) => <RuleTarget rule={rule} />,
        },
        {
          key: "audience",
          from: "sm",
          width: 220,
          header: t("pricing.rules.audience"),
          cell: (rule) => <Audience rule={rule} />,
        },
        {
          key: "method",
          width: 200,
          header: t("pricing.rules.method"),
          cell: (rule) => <MethodSummary method={rule.method} />,
        },
        {
          key: "updated",
          from: "lg",
          width: 170,
          header: t("pricing.rules.updated"),
          muted: true,
          cell: (rule) => <ListTime at={rule.updated_at} />,
        },
        {
          key: "enabled",
          width: 90,
          header: t("pricing.rules.enabled"),
          align: "end",
          cell: (rule) => <RuleSwitch rule={rule} onSwitch={onSwitch} />,
        },
      ]}
    />
  );
}

// Whom a rule prices for, as the board names it: every account, a tier by its name, or one account by its ID.
function Audience({ rule }: { rule: Rule }) {
  const { t } = useTranslation();
  const tiers = useQuery(tiersQuery());
  const { kind, id } = rule.audience;
  const tier = kind === "tier" ? tiers.data?.data.find((ref) => ref.id === id) : undefined;
  if (tier) return <>{t("pricing.audience.tierNamed", { name: tier.name })}</>;
  return (
    <>
      {t(`pricing.audience.${kind}`)}
      {id ? <Code>{` ${id}`}</Code> : null}
    </>
  );
}

// What a rule prices: every model, a model by its slug, or another kind of target by its ID. The row is the button
// that opens the rule, so the cell holds text alone.
function RuleTarget({ rule }: { rule: Rule }) {
  const { t } = useTranslation();
  const models = useQuery(listedModelsQuery);
  const { kind, id } = rule.target;
  if (kind === "model") return <Code>{models.data?.data.find((model) => model.id === id)?.slug ?? id}</Code>;
  return (
    <>
      {t(`pricing.target.${kind}`)}
      {id ? <Code>{` ${id}`}</Code> : null}
    </>
  );
}

function RuleSwitch({ rule, onSwitch }: { rule: Rule; onSwitch: ((rule: Rule) => void) | undefined }) {
  const { t } = useTranslation();
  return (
    <Switch
      label={t("pricing.rules.toggle", { target: t(`pricing.target.${rule.target.kind}`) })}
      checked={rule.enabled}
      disabled={onSwitch === undefined}
      onChange={() => onSwitch?.(rule)}
    />
  );
}
