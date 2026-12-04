import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import {
  ActionButton,
  CheckField,
  Cluster,
  Dialog,
  SegmentedControl,
  Stack,
  Text,
  TextArea,
  TextLink,
  useFormat,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { explainStopped, type Plan, planOf, runPlan } from "../bulk-run";
import { ChangeDialog } from "../change";
import { supplierQuery } from "../queries";
import { pastedTokens } from "./wizard-input";

type Group = AdminSchemas["SupplierGroup"];
type Step = { group: Group; token?: string };

// The relay way's last step (中转站的第三步): once the sync has read the site, its groups to take in, each with a token
// the system makes at the site (the default) or one pasted, 「分组名 空格 令牌」 a line. 「接入 N 个分组」 follows the
// ticks. Each group is one request; a group the server turns down is named with why, and the rest go on. A pasted
// token goes only into its request's body: the toast and the result name groups, never a token.
export function RelayGroups({
  supplierId,
  step,
  onClose,
}: {
  supplierId: string;
  step: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const detail = useQuery(supplierQuery(supplierId));
  const groups = (detail.data?.groups ?? []).filter((group) => group.present && !group.selected);
  const reading = !detail.data || detail.data.supplier.status === "connecting";
  if (reading || groups.length === 0) {
    return (
      <Dialog title={t("upstream.add")} onClose={onClose}>
        <Stack>
          {step}
          <Text tone="muted">
            {detail.isError
              ? t("upstream.wizard.groups.failed")
              : reading
                ? t("upstream.wizard.groups.reading")
                : t("upstream.wizard.groups.none")}
          </Text>
          <Cluster justify="end">
            <AccountLink supplierId={supplierId} />
            <ActionButton onClick={onClose}>{t("upstream.wizard.later")}</ActionButton>
          </Cluster>
        </Stack>
      </Dialog>
    );
  }
  return <GroupsDialog supplierId={supplierId} groups={groups} step={step} onClose={onClose} />;
}

function GroupsDialog({
  supplierId,
  groups,
  step,
  onClose,
}: {
  supplierId: string;
  groups: Group[];
  step: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [source, setSource] = useState<"make" | "paste">("make");
  const [pasted, setPasted] = useState("");
  const chosen = groups.filter((group) => picked.has(group.id));
  const once = usePlanOnce();
  const toggle = (id: string) =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const read = (): Plan<Step, unknown> | { problem: string } => {
    if (chosen.length === 0) return { problem: t("upstream.wizard.groups.pick") };
    if (source === "make") return once(chosen.map((group) => ({ group })));
    const { tokens, missing } = pastedTokens(
      pasted,
      chosen.map((group) => group.name),
    );
    if (missing.length > 0) return { problem: t("upstream.wizard.groups.missing", { names: missing.join("、") }) };
    return once(chosen.map((group) => ({ group, token: tokens.get(group.name) })));
  };
  return (
    <ChangeDialog
      operation={`groups-on:relay:${supplierId}`}
      title={t("upstream.add")}
      intro={step}
      action={t("upstream.wizard.groups.action", { count: chosen.length })}
      fields={() => (
        <GroupFields
          groups={groups}
          picked={picked}
          onToggle={toggle}
          source={source}
          onSource={setSource}
          pasted={pasted}
          onPaste={setPasted}
        />
      )}
      read={read}
      send={(plan, { reason }) =>
        runPlan(
          plan,
          (one) => one.group.id,
          (one, key) => connect(supplierId, one, reason, key),
        )
      }
      explain={(error) => explainStopped<Step>(t, error, (one) => one.group.name, errors.message)}
      done={(plan) => (
        <>
          <Text>{saidOf(t, errors.message, chosen, plan)}</Text>
          <Text tone="muted">{t("upstream.wizard.checking")}</Text>
          <AccountLink supplierId={supplierId} />
        </>
      )}
      onClose={onClose}
    />
  );
}

// The plan of what was ticked and pasted, made once for it: a send again after a refusal that stopped it keeps its keys
// and does only the rest (bulk-run.ts); a change of the ticks or the tokens is another plan.
function usePlanOnce() {
  const made = useRef<{ said: string; plan: Plan<Step, unknown> } | undefined>(undefined);
  return (steps: Step[]) => {
    const said = JSON.stringify(steps.map((one) => [one.group.id, one.token ?? ""]));
    if (made.current?.said !== said) made.current = { said, plan: planOf<Step>(steps) };
    return made.current.plan;
  };
}

// How many groups were taken in, and the ones the server turned down, each with why; never a token.
function saidOf(
  t: TFunction<"admin">,
  message: (error: unknown) => string,
  chosen: readonly Group[],
  plan: Plan<Step, unknown>,
) {
  const done = t("upstream.wizard.groups.done", { count: plan.answers.size });
  const refused = chosen
    .filter((group) => plan.refused.has(group.id))
    .map((group) => t("upstream.bulk.why", { name: group.name, why: message(plan.refused.get(group.id)) }));
  return refused.length === 0
    ? done
    : `${done}${t("upstream.bulk.sep.sentence")}${t("upstream.bulk.refused", { names: refused.join("、") })}`;
}

// One group taken in, with the token the system makes or the one pasted for it, which goes only into this body.
const connect = (supplierId: string, { group, token }: Step, reason: string, key: string) =>
  unwrapChange(
    adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/groups/{group_id}/connection", {
      params: { path: { supplier_id: supplierId, group_id: group.id }, header: { "Idempotency-Key": key } },
      body: token ? { key_source: "paste", key: token, reason } : { key_source: "make", reason },
    }),
  );

// The groups to tick, each with its ratio and models, and where their tokens come from.
function GroupFields({
  groups,
  picked,
  onToggle,
  source,
  onSource,
  pasted,
  onPaste,
}: {
  groups: Group[];
  picked: ReadonlySet<string>;
  onToggle: (id: string) => void;
  source: "make" | "paste";
  onSource: (source: "make" | "paste") => void;
  pasted: string;
  onPaste: (text: string) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <>
      {groups.map((group) => (
        <CheckField
          key={group.id}
          label={group.name}
          hint={t("upstream.wizard.groups.row", { ratio: format.decimal(group.ratio), count: group.model_count ?? 0 })}
          checked={picked.has(group.id)}
          onChange={() => onToggle(group.id)}
        />
      ))}
      <SegmentedControl
        label={t("upstream.connectGroup.token")}
        value={source}
        options={[
          { value: "make", label: t("upstream.connectGroup.make") },
          { value: "paste", label: t("upstream.connectGroup.paste") },
        ]}
        onChange={onSource}
      />
      {source === "paste" ? (
        <TextArea
          label={t("upstream.wizard.groups.tokens")}
          hint={t("upstream.wizard.groups.tokensHint")}
          rows={4}
          value={pasted}
          onChange={(event) => onPaste(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      ) : (
        <Text size="sm" tone="muted">
          {t("upstream.wizard.groups.makeHint")}
        </Text>
      )}
    </>
  );
}

// 看这个账号: the new account's page.
export function AccountLink({ supplierId, tab }: { supplierId: string; tab?: "models" }) {
  const { t } = useTranslation();
  return (
    <TextLink>
      <Link to="/suppliers/$supplierId" params={{ supplierId }} search={tab ? { tab } : {}}>
        {t(tab ? "upstream.wizard.toModels" : "upstream.wizard.open")}
      </Link>
    </TextLink>
  );
}
