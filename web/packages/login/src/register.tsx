import type { Schemas } from "@axiom/api";
import LoginButton from "@axiom/boards/Login/regions/LoginButton";
import LoginNote from "@axiom/boards/Login/regions/LoginNote";
import LoginPrimary from "@axiom/boards/Login/regions/LoginPrimary";
import { Stack } from "@axiom/ui";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Attempt, useAttempt } from "./attempt";
import { canSubmitWithLegal, LegalConsent, useLegalConsent } from "./legal";
import { LoginFrame, type Stage, useStage } from "./login-frame";
import { EmailField, FormProblem, InputField, LoginGate, NoteAction, primaryLook, RouteNote } from "./login-parts";
import { useLoginNavigation } from "./navigation";
import { siteQuery } from "./queries";
import { type Outcome, useRegisterForm } from "./register-form";
import { useFocusAgain } from "./request-state";
import { AnswerStep } from "./way-on";

// Registration, as the site takes new users (getSite's registration): open, with an invite code or without; invite, with
// one; or not at all. One code field takes either kind of code, a user's or an operator's. A site that verifies
// addresses asks for the 6-digit code it mails first. The answer signs the user in, and the gate then moves on to the
// console; a browser signed in already is sent on by the gate, as on the sign-in page.
export default function Register() {
  return (
    <LoginGate stage="guest">
      <RegisterPage />
    </LoginGate>
  );
}

type Site = Schemas["Site"];

function RegisterPage() {
  const { t } = useTranslation("login");
  const site = useQuery(siteQuery);
  const stage = useStage();
  const attempt = useAttempt();
  if (!site.data) return <SiteUnread site={site} stage={stage} attempt={attempt} />;
  if (site.data.registration === "closed")
    return (
      <RegisterFrame sub={t("auth.register.closed")} stage={stage} attempt={attempt} step="closed">
        <HaveAccount />
      </RegisterFrame>
    );
  return <RegisterForm site={site.data} stage={stage} attempt={attempt} />;
}

// The form of a step that asks: its title, its line, and what to do with a submit (none: a step with nothing to send).
function RegisterFrame({
  sub,
  step,
  stage,
  attempt,
  onSubmit,
  children,
}: {
  sub?: string;
  step: string;
  stage: Stage;
  attempt: Attempt;
  onSubmit?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation("login");
  return (
    <LoginFrame
      title={t("auth.register.title")}
      sub={sub}
      step={step}
      shape="start"
      attempt={attempt}
      stage={stage}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      {children}
    </LoginFrame>
  );
}

// The way to sign in from a registration that has not happened: the gate keeps this page to a browser signed out.
function HaveAccount() {
  const { t } = useTranslation("login");
  const next = useLoginNavigation().search.next;
  return (
    <RouteNote
      to="/sign-in"
      lead={t("auth.register.haveAccount")}
      label={t("auth.register.signIn")}
      next={next}
      prominent
    />
  );
}

// Before the site's settings say how it takes new users: their read under way, or failed, with a retry.
function SiteUnread({ site, stage, attempt }: { site: UseQueryResult<Site>; stage: Stage; attempt: Attempt }) {
  const { t } = useTranslation("login");
  return (
    <RegisterFrame step="site" stage={stage} attempt={attempt}>
      {site.isError ? (
        <>
          <FormProblem message={t("auth.register.siteFailed")} />
          <NoteAction label={t("auth.register.retry")} onPress={() => void site.refetch()} />
        </>
      ) : (
        <LoginNote t={String}>
          <span role="status">{t("auth.register.loading")}</span>
        </LoginNote>
      )}
      <HaveAccount />
    </RegisterFrame>
  );
}

function RegisterForm({ site, stage, attempt }: { site: Site; stage: Stage; attempt: Attempt }) {
  const { t } = useTranslation("login");
  const legal = useLegalConsent();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const form = useRegisterForm(site, stage, attempt, legal.versions, setOutcome, legal.reload);
  const editAgain = useFocusAgain(form.email.input);
  if (outcome)
    return (
      <Registered
        outcome={outcome}
        attempt={attempt}
        stage={stage}
        onAgain={() =>
          editAgain(() => {
            attempt.dismiss();
            setOutcome(null);
          })
        }
      />
    );
  const blocked = form.blocked || !canSubmitWithLegal(legal);
  return (
    <RegisterFrame
      sub={t("auth.register.description")}
      step="register"
      stage={stage}
      attempt={attempt}
      onSubmit={form.submit}
    >
      <RegisterFields site={site} form={form} />
      <LegalConsent consent={legal} />
      <FormProblem id="register-problem" message={form.problem} />
      {form.working ? (
        <LoginNote t={String}>
          <span role="status">{t("auth.register.working")}</span>
        </LoginNote>
      ) : null}
      <LoginPrimary
        t={String}
        label={<span>{t("auth.register.submit")}</span>}
        values={{ disabled: blocked, style: primaryLook(blocked) }}
      />
      <HaveAccount />
    </RegisterFrame>
  );
}

// The four fields, in the order the page asks for them; the email code's only where the site verifies addresses.
function RegisterFields({ site, form }: { site: Site; form: ReturnType<typeof useRegisterForm> }) {
  const { t } = useTranslation("login");
  return (
    <>
      <EmailField
        id="register-email"
        problemId="register-email-problem"
        email={form.email.value}
        input={form.email.input}
        problem={form.email.problem}
        invalid={form.email.problem !== ""}
        onInput={form.email.type}
      />
      {site.email_verification ? <EmailCode form={form} mailDown={site.email_delivery === false} /> : null}
      <InputField
        id="register-password"
        problemId="register-password-problem"
        label={t("auth.password", { ns: "common" })}
        name="password"
        type="password"
        autoComplete="new-password"
        input={form.password.input}
        problem={form.password.problem}
        invalid={form.password.problem !== ""}
        onInput={form.password.type}
      />
      <InputField
        id="register-invite"
        problemId="register-invite-problem"
        label={t(site.registration === "invite" ? "auth.register.inviteRequired" : "auth.register.inviteOptional")}
        name="invite_code"
        type="text"
        autoComplete="off"
        value={form.invite.start}
        input={form.invite.input}
        problem={form.invite.problem}
        invalid={form.invite.problem !== ""}
        onInput={form.invite.type}
      />
      {form.invite.fromLink ? (
        <LoginNote t={String}>
          <span>{t("auth.register.fromLink")}</span>
        </LoginNote>
      ) : null}
    </>
  );
}

// The email code's field and the button that mails it, which counts down the minute before another may be sent. A node
// that sends no mail cannot send one, which the step says; a code already received can still be used.
function EmailCode({ form, mailDown }: { form: ReturnType<typeof useRegisterForm>; mailDown: boolean }) {
  const { t } = useTranslation("login");
  const { code } = form;
  return (
    <>
      <InputField
        id="register-code"
        problemId="register-code-problem"
        label={t("auth.register.code")}
        name="email_code"
        type="text"
        autoComplete="one-time-code"
        input={code.input}
        problem={code.problem}
        invalid={code.problem !== ""}
        onInput={code.type}
      />
      <Stack gap={12} above={12}>
        <LoginButton
          t={String}
          label={
            code.wait > 0
              ? t("auth.register.resendIn", { seconds: code.wait })
              : t(code.sent ? "auth.register.resendCode" : "auth.register.sendCode")
          }
          values={{ disabled: code.wait > 0 || form.blocked || mailDown, onPress: code.send }}
        />
      </Stack>
      {mailDown ? (
        <LoginNote t={String}>
          <span>{t("auth.register.mailDown")}</span>
        </LoginNote>
      ) : null}
      {code.sent ? (
        <LoginNote t={String}>
          <span role="status">{t("auth.register.codeSent")}</span>
        </LoginNote>
      ) : null}
    </>
  );
}

// A registration's answer when the page did not go on by itself: the account was made, or the answer never came. The
// form is one step back, its address kept, to register again.
function Registered({
  outcome,
  attempt,
  stage,
  onAgain,
}: {
  outcome: Outcome;
  attempt: Attempt;
  stage: Stage;
  onAgain: () => void;
}) {
  const { t } = useTranslation("login");
  const words = {
    made: { title: t("auth.register.madeTitle"), sub: t("auth.register.made"), again: "" },
    unknown: {
      title: t("auth.register.unknownTitle"),
      sub: t("auth.register.unknown"),
      again: t("auth.register.again"),
    },
  }[outcome];
  return (
    <AnswerStep
      title={words.title}
      sub={words.sub}
      step={outcome}
      shape="enter"
      signIn={t("auth.register.signIn")}
      attempt={attempt}
      stage={stage}
    >
      {words.again ? <NoteAction label={words.again} onPress={onAgain} /> : null}
    </AnswerStep>
  );
}
