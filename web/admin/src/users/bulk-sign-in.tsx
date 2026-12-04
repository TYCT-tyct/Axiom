import { adminApi, unwrapEmptyChange } from "@axiom/api";
import { useErrors, useSession } from "@axiom/app";
import { ActionButton, type Selection, SelectionBar, Text } from "@axiom/ui";
import type { TFunction } from "i18next";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { explainStopped, planOf } from "../bulk-run";
import { ChangeDialog } from "../change";
import { say } from "../toasts";
import { applyBulk, type Direction, planBulk } from "./bulk-plan";
import type { User } from "./user-list";

const shown = 5;

// A user by name and email: two people may share a name, and the email is what tells their accounts apart.
const who = (user: User) => (user.display_name ? `${user.display_name} (${user.email})` : user.email);

// The bar under the users table while some are ticked (the design's 底部「停用登录」「恢复登录」): each button asks, in the
// usual change dialog, to stop or restore the sign-in of the users it reaches. Who it does not reach is said first; when
// it reaches nobody, a line says why and no dialog opens.
export function BulkSignIn({ picked, selection }: { picked: readonly User[]; selection: Selection }) {
  const { t } = useTranslation();
  const selfId = useSession().user.id;
  // What the dialog is for is fixed when it is asked: the list refreshes once a change is made, and the users it was
  // made for must not turn into those left to do.
  const [asked, setAsked] = useState<{ direction: Direction } & ReturnType<typeof planBulk>>();
  const ask = (direction: Direction) => {
    const plan = planBulk(picked, direction, selfId);
    if (plan.targets.length > 0) return setAsked({ direction, ...plan });
    const same = direction === "off" ? "sameOff" : "sameOn";
    say(
      plan.skipped.same === picked.length
        ? t(`users.bulk.none.${same}`)
        : t("users.bulk.none.other", { skipped: skippedText(t, plan.skipped, direction) }),
    );
  };
  return (
    <>
      <SelectionBar selection={selection} unit={t("users.bulk.unit")}>
        <ActionButton size="sm" variant="sec" onClick={() => ask("off")}>
          {t("users.account.disableSignIn")}
        </ActionButton>
        <ActionButton size="sm" variant="sec" onClick={() => ask("on")}>
          {t("users.account.enableSignIn")}
        </ActionButton>
      </SelectionBar>
      {asked ? (
        <BulkSignInDialog
          {...asked}
          onClose={(changed) => {
            setAsked(undefined);
            if (changed) selection.clear();
          }}
        />
      ) : null}
    </>
  );
}

type Skipped = ReturnType<typeof planBulk>["skipped"];

// What was left out, in words: "已跳过：你自己、2 人已经停用了登录".
function skippedText(t: TFunction, skipped: Skipped, direction: Direction) {
  const parts = [
    skipped.self ? t("users.bulk.skip.self") : undefined,
    skipped.deactivated ? t("users.bulk.skip.deactivated", { count: skipped.deactivated }) : undefined,
    skipped.unknown ? t("users.bulk.skip.unknown", { count: skipped.unknown }) : undefined,
    skipped.same
      ? t(`users.bulk.skip.${direction === "off" ? "sameOff" : "sameOn"}`, { count: skipped.same })
      : undefined,
  ].filter((part) => part !== undefined);
  return parts.length ? t("users.bulk.skipped", { parts: parts.join(t("users.roleSeparator")) }) : "";
}

function BulkSignInDialog({
  direction,
  targets,
  skipped,
  onClose,
}: {
  direction: Direction;
  targets: User[];
  skipped: Skipped;
  onClose: (changed: boolean) => void;
}) {
  const { t } = useTranslation();
  const off = direction === "off";
  const changed = useRef(false);
  const errors = useErrors();
  // The plan is made once, so a send again after a refusal that stopped it keeps its keys and does only the rest.
  const [plan] = useState(() => planOf<User>(targets));
  const state = (stopped: boolean) => t(stopped ? "users.account.signInDisabled" : "users.account.signInActive");
  const names = targets.slice(0, shown).map(who);
  const more = targets.length - names.length;
  const count = targets.length;
  return (
    <ChangeDialog
      title={t(off ? "users.bulk.offTitle" : "users.bulk.onTitle", { count })}
      // One dialog is one change of these users; another picking is another change, so an unsettled try is not met again.
      operation={`users-sign-in-bulk:${direction}:${targets
        .map((user) => user.id)
        .toSorted()
        .join(",")}`}
      intro={
        <>
          <Text>
            {names.join(t("users.roleSeparator"))}
            {more > 0 ? ` ${t("users.bulk.more", { count: more })}` : ""}
          </Text>
          <p>{t(off ? "users.account.signInChange.intro" : "users.account.signInChange.enableIntro")}</p>
          {skippedText(t, skipped, direction) ? <Text tone="muted">{skippedText(t, skipped, direction)}</Text> : null}
        </>
      }
      action={t(off ? "users.account.disableSignIn" : "users.account.enableSignIn")}
      danger={off}
      diff={[{ label: t("users.account.signIn"), before: state(!off), after: state(off) }]}
      verdict
      read={() => ({ disabled: off })}
      explain={(error) => explainStopped<User>(t, error, who, errors.message)}
      send={async (body, { reason }) => {
        const outcome = await applyBulk(plan, (user, itemKey) =>
          unwrapEmptyChange(
            adminApi.PUT("/api/admin/v1/users/{user_id}/sign-in", {
              params: { path: { user_id: user.id }, header: { "Idempotency-Key": itemKey } },
              body: { ...body, reason },
            }),
          ),
        );
        changed.current = outcome.done.length > 0;
        return { data: outcome, replayed: false };
      }}
      done={(outcome) => <BulkResult outcome={outcome} off={off} />}
      onClose={() => onClose(changed.current)}
    />
  );
}

// What a bulk change did, user by user: those done, then those the server refused with its reason in plain words.
function BulkResult({
  outcome: { done, failed },
  off,
}: {
  outcome: Awaited<ReturnType<typeof applyBulk>>;
  off: boolean;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <>
      {done.length > 0 ? (
        <>
          <Text>{t(off ? "users.bulk.doneOff" : "users.bulk.doneOn", { count: done.length })}</Text>
          <ul>
            {done.map((user) => (
              <li key={user.id}>{who(user)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {failed.length > 0 ? (
        <>
          <Text tone="muted">{t("users.bulk.failed")}</Text>
          <ul>
            {failed.map(({ user, error }) => (
              <li key={user.id}>{t("users.bulk.failedItem", { who: who(user), message: errors.message(error) })}</li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
