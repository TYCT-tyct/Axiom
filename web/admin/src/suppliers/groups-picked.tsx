import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { ActionButton, SelectionBar, type useSelection } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { explainStopped, type Plan, planOf, runPlan } from "../bulk-run";
import { ChangeDialog } from "../change";
import type { SupplierView } from "../queries";
import { say } from "../toasts";
import { keepPicked } from "./parts";
import { groupMove } from "./supplier-account";

type Group = AdminSchemas["SupplierGroup"];
type Move = NonNullable<ReturnType<typeof groupMove>>;
type Step = { group: Group; move: Move };

const header = (key: string) => ({ "Idempotency-Key": key });

// One group's move, as the API takes it: connected with a token the system makes, or switched on or off by its
// selection (the token stays).
function send(supplierId: string, { group, move }: Step, reason: string, key: string) {
  const path = { supplier_id: supplierId, group_id: group.id };
  return move === "connect"
    ? unwrapChange(
        adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/groups/{group_id}/connection", {
          params: { path, header: header(key) },
          body: { key_source: "make", reason },
        }),
      )
    : unwrapChange(
        adminApi.PUT("/api/admin/v1/suppliers/{supplier_id}/groups/{group_id}", {
          params: { path, header: header(key) },
          body: { selected: move === "resume", reason },
        }),
      );
}

// The steps a choice makes of the picked groups: each one it applies to (groupMove), in the table's order.
function stepsFor(detail: SupplierView, picked: readonly Group[], to: "on" | "off"): Step[] {
  const token = (group: Group) =>
    detail.credentials.some((credential) => credential.group_id === group.id && credential.status !== "erased");
  return picked.flatMap((group) => {
    const move = groupMove(group, token(group), to);
    return move ? [{ group, move }] : [];
  });
}

// The bar over the groups table while groups are picked (分组的多选): 接入 takes in only the groups not in yet, with a
// token the system makes for a new one, and 停用 stops the ones in use, keeping their tokens. The design's 重建令牌 and
// 测试 have no operation for a group and are not offered. Once a change is done, the groups the server turned down
// stay picked.
export function GroupsPicked({
  detail,
  selection,
}: {
  detail: SupplierView;
  selection: ReturnType<typeof useSelection>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"on" | "off" | null>(null);
  const picked = detail.groups.filter((group) => selection.keys.has(group.id));
  const start = (to: "on" | "off") =>
    stepsFor(detail, picked, to).length > 0 ? setOpen(to) : say(t(`upstream.groupsBulk.${to}.none`), { kind: "bad" });
  return (
    <>
      <SelectionBar selection={selection} unit={t("upstream.groupsBulk.unit")}>
        {(["on", "off"] as const).map((to) => (
          <ActionButton key={to} variant="sec" size="sm" onClick={() => start(to)}>
            {t(`upstream.groupsBulk.${to}.button`)}
          </ActionButton>
        ))}
      </SelectionBar>
      {open ? (
        <GroupsDialog
          detail={detail}
          steps={stepsFor(detail, picked, open)}
          to={open}
          onDone={keepPicked(selection)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}

function GroupsDialog({
  detail,
  steps: given,
  to,
  onDone,
  onClose,
}: {
  detail: SupplierView;
  steps: Step[];
  to: "on" | "off";
  onDone: (refused: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  // The groups as they were when the dialog opened: a refresh underneath does not change what the person confirms.
  const [steps] = useState(given);
  // The plan is made once, so a send again after a refusal that stopped it keeps its keys and does only the rest.
  const [plan] = useState(() => planOf<Step>(steps));
  const names = steps.map((step) => step.group.name).join("、");
  const said = (plan: Plan<Step, unknown>, replayed: boolean) => {
    onDone([...plan.refused.keys()]);
    const done = replayed
      ? t("change.replayedToast")
      : t(`upstream.groupsBulk.${to}.done`, { count: plan.answers.size });
    const refused = steps
      .filter((step) => plan.refused.has(step.group.id))
      .map((step) =>
        t("upstream.bulk.why", { name: step.group.name, why: errors.message(plan.refused.get(step.group.id)) }),
      );
    if (refused.length === 0) return done;
    return `${done}${t("upstream.bulk.sep.sentence")}${t("upstream.bulk.refused", { names: refused.join("、") })}`;
  };
  return (
    <ChangeDialog
      operation={`groups-${to}:${steps.map((step) => step.group.id).join(",")}`}
      title={t(`upstream.groupsBulk.${to}.title`, { count: steps.length })}
      intro={<p>{t("upstream.groupsBulk.intro", { name: detail.supplier.name, names })}</p>}
      warn={to === "off" ? t("upstream.stopGroup.warn") : undefined}
      action={t(`upstream.groupsBulk.${to}.action`)}
      read={() => plan}
      send={(sent, { reason }) =>
        runPlan(
          sent,
          (step) => step.group.id,
          (step, key) => send(detail.supplier.id, step, reason, key),
        )
      }
      explain={(error) => explainStopped<Step>(t, error, (step) => step.group.name, errors.message)}
      done={() => null}
      toast={said}
      tellsReplay
      onClose={onClose}
    />
  );
}
