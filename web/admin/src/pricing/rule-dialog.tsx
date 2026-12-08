import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { readForm } from "@axiom/app";
import { ActionButton, Card, InlineError, Stack } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, type Context, isProblem, type Problem, useSnapshot } from "../change";
import { useInvalid } from "../models/price-fields";
import { listedModelsQuery } from "../queries";
import { type PreviewRequest, PreviewResult } from "./preview";
import { readRule } from "./read-rule";
import { type Rule, RuleFields } from "./rule-fields";

type PricingRule = AdminSchemas["PricingRule"];

function useWords() {
  const { t } = useTranslation();
  return {
    ...useInvalid(),
    target: t("pricing.rule.invalid.target"),
    audience: t("pricing.rule.invalid.audience"),
    ratio: t("pricing.rule.invalid.ratio"),
    multiplier: t("pricing.rule.invalid.multiplier"),
  };
}

// How many models a rule's own preview prices: enough to see what the rule does, few enough to read in a dialog.
const previewModels = 20;

// RulePreview prices a few models with the rule as typed so far, in place of the rule being changed, before it is
// saved. The button reads the form it sits in.
function RulePreview({ replaces, existing }: { replaces?: PricingRule; existing?: Rule }) {
  const { t } = useTranslation();
  const words = useWords();
  const models = useQuery(listedModelsQuery);
  const [request, setRequest] = useState<PreviewRequest | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Card
      title={t("pricing.preview.title")}
      actions={
        <ActionButton
          size="sm"
          disabled={!models.data}
          onClick={(event) => {
            const form = event.currentTarget.form;
            const rule = form ? readRule(readForm(form), words, existing) : null;
            if (rule === null || isProblem(rule)) {
              setProblem(rule?.problem ?? null);
              return;
            }
            setProblem(null);
            setRequest({
              model_ids: (models.data?.data ?? []).slice(0, previewModels).map((model) => model.id),
              tier_id: rule.audience.kind === "tier" ? (rule.audience.id as AdminSchemas["TierId"]) : undefined,
              account_id:
                rule.audience.kind === "account" ? (rule.audience.id as AdminSchemas["AccountId"]) : undefined,
              rule,
              replaces_rule_id: replaces?.id,
            });
          }}
        >
          {t("pricing.rule.previewRun")}
        </ActionButton>
      }
    >
      <Stack gap={12}>
        {problem ? <InlineError>{problem}</InlineError> : null}
        <PreviewResult request={request} />
      </Stack>
    </Card>
  );
}

function Saved({ enabled }: Pick<PricingRule, "enabled">) {
  const { t } = useTranslation();
  return <p>{t("pricing.rule.saved", { state: t(enabled ? "pricing.on" : "pricing.off") })}</p>;
}

function updateRule(live: PricingRule, input: Rule, { key, reason }: Context) {
  return unwrapChange(
    adminApi.PUT("/api/admin/v1/pricing/rules/{rule_id}", {
      params: { path: { rule_id: live.id }, header: { "Idempotency-Key": key } },
      body: { rev: live.rev, rule: input, reason },
    }),
  );
}

// A rule says what it prices, for whom, how, and within what limits. Two rules with the same target and audience cannot
// both exist, so a rule is changed rather than added twice; it is never deleted, only turned off, so the history stays.
export function RuleDialog({ rule: live, onClose }: { rule?: PricingRule; onClose: () => void }) {
  const { t } = useTranslation();
  const words = useWords();
  const [rule, reload] = useSnapshot(live);
  const read = (values: Record<string, string>): Rule | Problem => readRule(values, words, rule);
  return (
    <ChangeDialog
      operation={`pricing-rule:${rule?.id ?? "new"}`}
      reload={reload}
      title={rule ? t("pricing.rule.editTitle") : t("pricing.rule.newTitle")}
      intro={<p>{t("pricing.rule.intro")}</p>}
      action={rule ? t("pricing.rule.save") : t("pricing.rule.create")}
      fields={() => (
        <>
          <RuleFields rule={rule} />
          <RulePreview replaces={rule} existing={rule} />
        </>
      )}
      read={read}
      send={(input, { reason, key }) =>
        rule
          ? updateRule(rule, input, { reason, key })
          : unwrapChange(
              adminApi.POST("/api/admin/v1/pricing/rules", {
                params: { header: { "Idempotency-Key": key } },
                body: { rule: input, reason },
              }),
            )
      }
      done={(saved) => <Saved enabled={saved.enabled} />}
      onClose={onClose}
    />
  );
}

// 启用 on a rule's row: the rule as it is with only `enabled` turned over, as of its revision. Constraints go as none,
// which a stored rule that still has one needs (api/admin.yaml PricingConstraints).
export function RuleEnabledDialog({ rule, onClose }: { rule: PricingRule; onClose: () => void }) {
  const { t } = useTranslation();
  const next = !rule.enabled;
  const mode = next ? "enable" : "disable";
  return (
    <ChangeDialog
      operation={`pricing-rule:${rule.id}:${mode}`}
      title={t(`pricing.rule.${mode}.title`)}
      intro={<p>{t(`pricing.rule.${mode}.body`)}</p>}
      action={t(`pricing.rule.${mode}.action`)}
      danger={!next}
      read={() => next}
      send={(enabled, context) =>
        updateRule(
          rule,
          { enabled, target: rule.target, audience: rule.audience, method: rule.method, constraints: {} },
          context,
        )
      }
      done={(saved) => <Saved enabled={saved.enabled} />}
      onClose={onClose}
    />
  );
}
