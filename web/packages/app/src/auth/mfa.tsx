import { FormError, LinkButton, Stack, SubmitButton, TextField } from "@axiom/ui";
import { type UseMutationResult, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useErrors } from "../errors";
import { readForm } from "../forms";
import {
  Gate,
  pendingOver,
  sessionBinding,
  UnreadSession,
  useAdoptGrant,
  useEndPending,
  useSession,
  useVerifyMfa,
} from "../session";
import { AuthFrame, type Brand, OtherAccount } from "./frame";

// MfaPage asks a signed-in password for its second step: the authenticator's six digits, or, when the phone is not at
// hand, a recovery code; the server takes either as the code. A pending sign-in that is over is signed out, and the
// sign-in page says so. colophon is the app's line under the card (AuthFrame).
export function MfaPage({ brand, colophon }: { brand?: Brand; colophon?: string }) {
  return (
    <Gate stage="pending">
      <MfaForm brand={brand} colophon={colophon} />
    </Gate>
  );
}

function MfaForm({ brand, colophon }: { brand?: Brand; colophon?: string }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const verify = useVerifyMfa();
  const endPending = useEndPending();
  const pending = sessionBinding(useSession());
  const end = useMutation({ mutationFn: () => endPending(pending) });
  const [recovery, setRecovery] = useState(false);
  if (verify.error instanceof UnreadSession) return <Unread brand={brand} unread={verify.error} />;
  if (pendingOver(verify.error)) return <Ended brand={brand} end={end} />;
  return (
    <AuthFrame
      title={t("auth.mfa.title")}
      description={t(recovery ? "auth.mfa.recoveryDescription" : "auth.mfa.appDescription")}
      brand={brand}
      colophon={colophon}
      footer={
        <>
          <LinkButton onClick={() => setRecovery(!recovery)}>
            {t(recovery ? "auth.mfa.useApp" : "auth.mfa.useRecovery")}
          </LinkButton>
          <OtherAccount />
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const code = (readForm(event.currentTarget).code ?? "").trim();
          if (code && !verify.isPending) {
            verify.mutate({ code }, { onError: (error) => pendingOver(error) && end.mutate() });
          }
        }}
      >
        <Stack gap={16}>
          {verify.isError ? <FormError>{errors.message(verify.error)}</FormError> : null}
          <TextField
            key={recovery ? "recovery" : "app"}
            label={t(recovery ? "auth.mfa.recoveryCode" : "auth.mfa.digits")}
            name="code"
            placeholder={recovery ? "xxxx-xxxx-xxxx-xxxx" : "000000"}
            inputMode={recovery ? undefined : "numeric"}
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
          />
          <SubmitButton pending={verify.isPending} wide>
            {t("auth.mfa.submit")}
          </SubmitButton>
        </Stack>
      </form>
    </AuthFrame>
  );
}

// A step that passed whose new session could not be read: the step is not offered again, only the read (UnreadSession).
function Unread({ brand, unread }: { brand?: Brand; unread: UnreadSession }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const adopt = useAdoptGrant();
  const reread = useMutation({ mutationFn: adopt });
  const failed = reread.error instanceof UnreadSession ? reread.error.reason : (reread.error ?? unread.reason);
  return (
    <AuthFrame title={t("auth.mfa.title")} description={t("auth.mfa.unread")} brand={brand}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!reread.isPending) reread.mutate(unread.csrf);
        }}
      >
        <FormError>{errors.message(failed)}</FormError>
        <SubmitButton pending={reread.isPending} wide>
          {t("state.retry")}
        </SubmitButton>
      </form>
    </AuthFrame>
  );
}

// A pending sign-in that is over: the code is not asked for any more. Its end (useEndPending) is under way, or failed,
// which is said with the way to try it again.
function Ended({ brand, end }: { brand?: Brand; end: UseMutationResult<void, Error, void> }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  return (
    <AuthFrame title={t("auth.mfa.title")} description={t("auth.mfa.over")} brand={brand}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!end.isPending) end.mutate();
        }}
      >
        {end.isError ? <FormError>{t("signOutFailed", { reason: errors.message(end.error) })}</FormError> : null}
        <SubmitButton pending={end.isPending} wide>
          {t("auth.mfa.again")}
        </SubmitButton>
      </form>
    </AuthFrame>
  );
}
