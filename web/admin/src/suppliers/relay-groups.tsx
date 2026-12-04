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
import { pastedTokens, type TokenProblem } from "./wizard-input";

type Group = AdminSchemas["SupplierGroup"];
type Step = { group: Group; token?: string };
type T = TFunction<"admin">;
// What one group's request came to: 201 is a key stored, 202 a key still being made (SupplierGroup alone).
type Answer = AdminSchemas["GroupConnected"] | Group;
const stored = (answer: Answer) => "credential" in answer;

// The relay way's last step (中转站的第三步): once the sync has read the site, every group it lists, the ones the sync
// took in already among them, each to be taken in with a token the system makes at the site or one pasted. The list is
// kept as it was first read, so what the dialog shows, and its result, do not move when the account is read again. A
// first read that ended needing a person says why and what to do; one that is still going says so.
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
  const [seen, setSeen] = useState<Group[]>();
  const data = detail.data;
  const listed = (data?.groups ?? []).filter((group) => group.present);
  const settled = data && data.supplier.status !== "connecting" && data.supplier.status !== "needs_attention";
  if (!seen && settled && listed.length > 0) setSeen(listed);
  if (seen) return <GroupsDialog supplierId={supplierId} groups={seen} step={step} onClose={onClose} />;
  const attention = data?.supplier.status === "needs_attention";
  return (
    <Dialog title={t("upstream.add")} onClose={onClose}>
      <Stack>
        {step}
        <Text tone={attention || detail.isError ? "warn" : "muted"}>
          {waitingWords(t, {
            attention,
            failed: detail.isError,
            settled: Boolean(settled),
            reason: data?.supplier.status_reason,
          })}
        </Text>
        <Cluster justify="end">
          <AccountLink supplierId={supplierId} tab={attention ? "settings" : undefined} />
          <ActionButton onClick={onClose}>{t("upstream.wizard.later")}</ActionButton>
        </Cluster>
      </Stack>
    </Dialog>
  );
}

// Why there is no list of groups yet: the first read needs a person (with its reason), it could not be read, it read
// none, or it is still going.
function waitingWords(
  t: T,
  { attention, failed, settled, reason }: { attention: boolean; failed: boolean; settled: boolean; reason?: string },
) {
  if (attention) return t("upstream.wizard.groups.attention", { reason: reason ?? "—" });
  if (failed) return t("upstream.wizard.groups.failed");
  return settled ? t("upstream.wizard.groups.none") : t("upstream.wizard.groups.reading");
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
  const [pasting, setPasting] = useState<ReadonlySet<string>>(new Set());
  const [pasted, setPasted] = useState("");
  const chosen = groups.filter((group) => picked.has(group.id));
  const once = usePlanOnce();
  const read = (): Plan<Step, Answer> | { problem: string } => {
    if (chosen.length === 0) return { problem: t("upstream.wizard.groups.pick") };
    const asked = chosen.filter((group) => pasting.has(group.id));
    if (asked.length === 0) return once(chosen.map((group) => ({ group })));
    const { tokens, missing, problems } = pastedTokens(
      pasted,
      asked.map((group) => group.name),
    );
    if (problems.length > 0) return { problem: problemsOf(t, problems) };
    if (missing.length > 0) return { problem: t("upstream.wizard.groups.missing", { names: missing.join("、") }) };
    const norm = (name: string) => name.trim().replace(/\s+/g, " ");
    return once(
      chosen.map((group) => ({ group, token: pasting.has(group.id) ? tokens.get(norm(group.name)) : undefined })),
    );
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
          onPick={(id) => setPicked(toggled(id))}
          pasting={pasting}
          onPaste={(id, on) => setPasting((was) => (was.has(id) === on ? was : toggled(id)(was)))}
          pasted={pasted}
          onPasted={setPasted}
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
      done={(plan) => <GroupsResult supplierId={supplierId} chosen={chosen} plan={plan} />}
      onClose={onClose}
    />
  );
}

const toggled = (id: string) => (was: ReadonlySet<string>) => {
  const next = new Set(was);
  if (!next.delete(id)) next.add(id);
  return next;
};

// What the pasted lines are wrong with, each by its line.
function problemsOf(t: T, problems: readonly TokenProblem[]) {
  return problems
    .map((problem) =>
      problem.kind === "sameName"
        ? t("upstream.wizard.groups.lines.sameName", { name: problem.name })
        : t(`upstream.wizard.groups.lines.${problem.kind}`, { line: problem.line, name: problem.name }),
    )
    .join(t("upstream.bulk.sep.account"));
}

// The plan of what was ticked and pasted, made once for it: a send again after a refusal that stopped it keeps its keys
// and does only the rest (bulk-run.ts); a change of the ticks or the tokens is another plan.
function usePlanOnce() {
  const made = useRef<{ said: string; plan: Plan<Step, Answer> } | undefined>(undefined);
  return (steps: Step[]) => {
    const said = JSON.stringify(steps.map((one) => [one.group.id, one.token ?? ""]));
    if (made.current?.said !== said) made.current = { said, plan: planOf<Step, Answer>(steps) };
    return made.current.plan;
  };
}

// The result, from the plan the dialog holds: groups whose key is stored, groups whose key is still being made (202,
// which takes traffic once the sync has it), and the ones the server turned down, each with why; never a token. Only
// when one at least is in does it say the quality check is running.
function GroupsResult({
  supplierId,
  chosen,
  plan,
}: {
  supplierId: string;
  chosen: readonly Group[];
  plan: Plan<Step, Answer>;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  const answers = [...plan.answers.values()];
  const ready = answers.filter(stored).length;
  const waiting = answers.length - ready;
  const refused = chosen
    .filter((group) => plan.refused.has(group.id))
    .map((group) => t("upstream.bulk.why", { name: group.name, why: errors.message(plan.refused.get(group.id)) }));
  return (
    <>
      {ready > 0 ? <Text>{t("upstream.wizard.groups.done", { count: ready })}</Text> : null}
      {waiting > 0 ? <Text>{t("upstream.wizard.groups.waiting", { count: waiting })}</Text> : null}
      {refused.length > 0 ? (
        <Text tone="warn">{t("upstream.wizard.groups.refused", { names: refused.join("、") })}</Text>
      ) : null}
      {answers.length > 0 ? <Text tone="muted">{t("upstream.wizard.checking")}</Text> : null}
      <AccountLink supplierId={supplierId} />
    </>
  );
}

// One group taken in, with the token the system makes or the one pasted for it, which goes only into this body.
const connect = (supplierId: string, { group, token }: Step, reason: string, key: string) =>
  unwrapChange(
    adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/groups/{group_id}/connection", {
      params: { path: { supplier_id: supplierId, group_id: group.id }, header: { "Idempotency-Key": key } },
      body: token ? { key_source: "paste", key: token, reason } : { key_source: "make", reason },
    }),
  );

// The groups to tick, each with its ratio and models (and whether the sync took it in already), and, once ticked,
// where its token comes from; one box takes the pasted tokens of every group set to paste.
function GroupFields({
  groups,
  picked,
  onPick,
  pasting,
  onPaste,
  pasted,
  onPasted,
}: {
  groups: Group[];
  picked: ReadonlySet<string>;
  onPick: (id: string) => void;
  pasting: ReadonlySet<string>;
  onPaste: (id: string, on: boolean) => void;
  pasted: string;
  onPasted: (text: string) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const row = (group: Group) =>
    t(group.selected ? "upstream.wizard.groups.rowIn" : "upstream.wizard.groups.row", {
      ratio: format.decimal(group.ratio),
      count: group.model_count ?? 0,
    });
  return (
    <>
      {groups.map((group) => (
        <Stack key={group.id} gap={4}>
          <CheckField
            label={group.name}
            hint={row(group)}
            checked={picked.has(group.id)}
            onChange={() => onPick(group.id)}
          />
          {picked.has(group.id) ? (
            <SegmentedControl
              label={t("upstream.wizard.groups.tokenOf", { name: group.name })}
              value={pasting.has(group.id) ? "paste" : "make"}
              options={[
                { value: "make", label: t("upstream.connectGroup.make") },
                { value: "paste", label: t("upstream.connectGroup.paste") },
              ]}
              onChange={(source) => onPaste(group.id, source === "paste")}
            />
          ) : null}
        </Stack>
      ))}
      {[...pasting].some((id) => picked.has(id)) ? (
        <TextArea
          label={t("upstream.wizard.groups.tokens")}
          hint={t("upstream.wizard.groups.tokensHint")}
          rows={4}
          value={pasted}
          onChange={(event) => onPasted(event.target.value)}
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

// 看这个账号: the new account's page, or one of its tabs.
export function AccountLink({ supplierId, tab }: { supplierId: string; tab?: "models" | "settings" }) {
  const { t } = useTranslation();
  return (
    <TextLink>
      <Link to="/suppliers/$supplierId" params={{ supplierId }} search={tab ? { tab } : {}}>
        {t(
          tab === "models"
            ? "upstream.wizard.toModels"
            : tab === "settings"
              ? "upstream.wizard.toLogin"
              : "upstream.wizard.open",
        )}
      </Link>
    </TextLink>
  );
}
