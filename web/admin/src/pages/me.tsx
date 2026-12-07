import {
  RecoveryDialog,
  ReplaceTotpDialog,
  SignOutError,
  useBeginTotp,
  useErrors,
  useSession,
  useSignOut,
} from "@axiom/app";
import { AdminCard as Card, SettingRow } from "@axiom/boards/ds";
import { ActionButton, Cluster, FormError, StatusDot, Text, useFormat } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import en from "../locales/en/me";
import zh from "../locales/zh/me";
import { PageBody } from "../parts";

export const messages = { zh: { me: zh }, en: { me: en } };

// Fewer recovery codes than this are marked, so the person makes new ones before they run out (adPg_me's M.codes < 4).
const fewCodes = 4;

// The person's own sign-in (adPg_me in admin_pages_c.js), reached from the avatar's menu: who they are, this session
// with signing out of it, and the two-step verification the admin always asks for, with replacing the authenticator
// and making new recovery codes. The session is the one the shell already holds. The recovery codes either change
// makes are shown once, above everything, by the host every page sits under, which keeps them until they are saved;
// two-step verification has no off switch here or anywhere.
export default function Me() {
  const { t } = useTranslation();
  return (
    <PageBody route="me" title={t("shell.myLogin")}>
      <AccountCard />
      <TwoStepCard />
    </PageBody>
  );
}

// Who is signed in, with the platform roles they hold, and this session: when it began, when it ends, signing out.
function AccountCard() {
  const { t } = useTranslation();
  const format = useFormat();
  const session = useSession();
  const signOut = useSignOut();
  const email = session.user.email;
  const roles = session.platform_roles ?? [];
  // A node older than the session's times only says when it ends if left idle.
  const { signed_in_at, idle_timeout_seconds, max_expires_at } = session;
  const detail =
    signed_in_at && idle_timeout_seconds && max_expires_at
      ? t("me.session.since", {
          at: format.shortDateTime(new Date(signed_in_at)),
          minutes: Math.round(idle_timeout_seconds / 60),
          until: format.shortDateTime(new Date(max_expires_at)),
        })
      : t("me.session.detail", { at: format.shortDateTime(new Date(session.expires_at)) });
  return (
    <Card title={t("me.account.title")} layout="rows">
      <SettingRow title={email.split("@")[0] ?? email} detail={email}>
        <Text as="span" tone="muted">
          {roles.length
            ? roles.map((role) => t(`users.roles.names.${role}`, { defaultValue: role })).join(t("me.account.and"))
            : t("me.account.noRole")}
        </Text>
      </SettingRow>
      <SettingRow title={t("me.session.title")} detail={detail}>
        <ActionButton disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          {t("me.session.signOut")}
        </ActionButton>
      </SettingRow>
      <SignOutError error={signOut.error} />
    </Card>
  );
}

// The authenticator, which can be replaced, and the recovery codes: how many are left, and making new ones.
function TwoStepCard() {
  const { t } = useTranslation();
  const errors = useErrors();
  const session = useSession();
  const beginReplace = useBeginTotp();
  const [regenerating, setRegenerating] = useState(false);
  const totp = session.totp_enabled ?? session.mfa_enabled;
  return (
    <>
      <Card title={t("me.twoStep.title")} lede={t("me.twoStep.lede")} layout="rows">
        <SettingRow title={t("me.twoStep.verifier")} detail={t("me.twoStep.verifierDetail")}>
          <Cluster gap={12}>
            <StatusDot tone={totp ? "ok" : "warn"}>{t(totp ? "me.twoStep.bound" : "me.twoStep.unbound")}</StatusDot>
            {totp ? (
              <ActionButton disabled={beginReplace.isPending} onClick={() => beginReplace.mutate()}>
                {t("me.twoStep.replace")}
              </ActionButton>
            ) : null}
          </Cluster>
        </SettingRow>
        {beginReplace.isError ? <FormError>{errors.message(beginReplace.error)}</FormError> : null}
        <SettingRow title={t("me.twoStep.codes")} detail={<CodesLeft left={session.recovery_codes_left} />}>
          <ActionButton onClick={() => setRegenerating(true)}>{t("me.twoStep.regenerate")}</ActionButton>
        </SettingRow>
      </Card>
      {regenerating ? <RecoveryDialog onClose={() => setRegenerating(false)} /> : null}
      {beginReplace.data ? <ReplaceTotpDialog setup={beginReplace.data} onClose={() => beginReplace.reset()} /> : null}
    </>
  );
}

// How many recovery codes still work, marked when few; a node that does not count them gets the general sentence.
function CodesLeft({ left }: { left: number | undefined }) {
  const { t } = useTranslation();
  if (left === undefined) {
    return t("me.twoStep.codesDetail");
  }
  return (
    <>
      {t("me.twoStep.codesUse")}
      {left < fewCodes ? (
        <Text as="span" tone="warn">
          {t("me.twoStep.codesFew", { count: left })}
        </Text>
      ) : (
        t("me.twoStep.codesLeft", { count: left })
      )}
    </>
  );
}
