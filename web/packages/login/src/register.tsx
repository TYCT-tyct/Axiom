import { ApiError, consoleApi, type Schemas, unwrap, unwrapEmpty } from "@axiom/api";
import { useErrors, useStartSession } from "@axiom/app";
import LoginButton from "@axiom/boards/Login/regions/LoginButton";
import LoginNote from "@axiom/boards/Login/regions/LoginNote";
import LoginPrimary from "@axiom/boards/Login/regions/LoginPrimary";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Attempt, useAttempt } from "./attempt";
import { type CodeMail, codeMailFor, normalAddress, secondsLeft, waitedOut } from "./code-mail";
import { keepInvite, keptInvite } from "./invite-memory";
import { canSubmitWithLegal, LegalConsent, useLegalConsent } from "./legal";
import { LoginFrame, type Stage, useStage } from "./login-frame";
import {
  EmailField,
  FormProblem,
  fieldRefused,
  hearAddress,
  InputField,
  LoginGate,
  NoteAction,
  primaryLook,
  RouteNote,
} from "./login-parts";
import { useLoginNavigation } from "./navigation";
import { solveProof } from "./proof";
import { siteQuery } from "./queries";
import { badEmail, badLength, unanswered, useCooldown, useFocusAgain, useMailLanguage } from "./request-state";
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

// What a registration led to when the page does not go on by itself (a session the answer set moves the gate): the
// account was made but its session could not be read, or the answer never came.
type Outcome = "made" | "unknown";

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
      <LoginButton
        t={String}
        label={
          code.wait > 0
            ? t("auth.register.resendIn", { seconds: code.wait })
            : t(code.sent ? "auth.register.resendCode" : "auth.register.sendCode")
        }
        values={{ disabled: code.wait > 0 || form.blocked || mailDown, onPress: code.send }}
      />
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

// useCodeMail is the code's mail of the address in the field (code-mail.ts): whether a code went there, and the wait
// before another, counted down once a second to 0.
function useCodeMail(address: string) {
  const [mail, setMail] = useState<CodeMail | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const current = codeMailFor(mail, address);
  const seconds = secondsLeft(current, now);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds, now]);
  return {
    sent: current?.sent ?? false,
    seconds,
    // note says the address to was mailed a code (or one had been before), and another may follow in waitFor seconds
    note: (to: string, sent: boolean, waitFor: number) => {
      const at = Date.now();
      setNow(at);
      setMail({
        to: normalAddress(to),
        sent: sent || (codeMailFor(mail, to)?.sent ?? false),
        until: at + waitFor * 1000,
      });
    },
  };
}

const resendAfter = 60;

// An address the server does not take for a registration: not an address, a domain the site does not take, or one
// registered already.
const emailRefused = (error: unknown) =>
  badEmail(error) ||
  (error instanceof ApiError && (error.code === "email_domain_not_allowed" || error.code === "email_taken"));
const codeRefused = (error: unknown) =>
  fieldRefused(error, "/email_code") ||
  (error instanceof ApiError && (error.code === "invalid_email_code" || error.code === "email_code_expired"));
const inviteRefused = (error: unknown) =>
  fieldRefused(error, "/invite_code") || (error instanceof ApiError && error.code === "invalid_invite");

type Name = "email" | "code" | "password" | "invite";

// useRegisterForm holds the form's four fields, what each says (none typed, or the refusal about it, cleared when that
// field is edited and only for it), the code's mail and its countdown, and the registration, whose answer is the
// session. Neither request is cancellable once sent: the code is mailed, and the registration sets the cookie.
function useRegisterForm(
  site: Site,
  stage: Stage,
  attempt: Attempt,
  consent: Schemas["LegalDocumentVersion"][] | undefined,
  onOutcome: (outcome: Outcome) => void,
  reloadLegal: () => void,
) {
  const { t } = useTranslation("login");
  const errors = useErrors();
  const start = useStartSession();
  const language = useMailLanguage();
  const [working, setWorking] = useState(false);
  const refs: Record<Name, RefObject<HTMLInputElement | null>> = {
    email: useRef(null),
    code: useRef(null),
    password: useRef(null),
    invite: useRef(null),
  };
  const [email, setEmail] = useState("");
  const codeMail = useCodeMail(email);
  const [missing, setMissing] = useState<Record<Name, boolean>>({
    email: false,
    code: false,
    password: false,
    invite: false,
  });
  const failed = attempt.failure ? attempt.failure.error : null;
  const [edited, setEdited] = useState<{ of: unknown; names: Name[] }>({ of: null, names: [] });
  const done = edited.of === failed ? edited.names : [];
  const cooling = useCooldown(attempt.failure?.kind === "register" ? failed : null);
  const invite = useInviteStart();
  const refusedAt: Record<Name, boolean> = {
    email: emailRefused(failed),
    code: codeRefused(failed),
    password: badLength(failed, "/password"),
    invite: inviteRefused(failed),
  };
  const missingText: Record<Name, string> = {
    email: t("auth.signIn.missingEmail"),
    code: t("auth.register.missingCode"),
    password: t("auth.signIn.missingPassword"),
    invite: t("auth.register.missingInvite"),
  };
  const refusal = (name: Name) =>
    name === "email" && badEmail(failed)
      ? t("auth.signIn.badEmail")
      : name === "password"
        ? t("auth.register.length")
        : errors.message(failed);
  const about = (name: Name) => refusedAt[name] && !done.includes(name);
  const said = (name: Name) => (missing[name] ? missingText[name] : about(name) ? refusal(name) : "");
  const field = (name: Name) => ({
    input: refs[name],
    problem: said(name),
    type: () => {
      setMissing((now) => ({ ...now, [name]: false }));
      if (about(name)) setEdited({ of: failed, names: [...done, name] });
    },
  });
  const fieldSaid = (["email", "code", "password", "invite"] as const).some((name) => said(name) !== "");
  const address = () => (refs.email.current?.value ?? email).trim();
  const proof = async (to: string) => {
    if (!site.human_check || !site.id) return undefined;
    setWorking(true);
    // let the note paint before the solver takes the main thread
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    return await solveProof(site.id, to.toLowerCase(), site.human_check.bits).finally(() => setWorking(false));
  };
  const sendCode = async (to: string) => {
    await unwrapEmpty(
      consoleApi.POST("/api/console/v1/auth/register/code", {
        body: { email: to, language, human_check: await proof(to) },
      }),
    );
    codeMail.note(to, true, resendAfter);
  };
  const register = async (body: Schemas["RegisterRequest"]) => {
    // where the site sends no code, the registration itself starts it, and an open one solves the human check here
    const human = !site.email_verification && site.registration === "open" ? await proof(body.email) : undefined;
    const grant = await unwrap(
      consoleApi.POST("/api/console/v1/auth/register", { body: { ...body, human_check: human } }),
    );
    const session = await start(grant.csrf_token).catch(() => null);
    if (!session) onOutcome("made");
  };
  const typeEmail = field("email").type;
  const typeInvite = field("invite").type;
  const read = () => {
    const values = {
      email: address(),
      code: (refs.code.current?.value ?? "").trim(),
      password: refs.password.current?.value ?? "",
      invite: (refs.invite.current?.value ?? "").trim(),
    };
    setEmail(refs.email.current?.value ?? email);
    const lacking = {
      email: !values.email,
      code: Boolean(site.email_verification) && !values.code,
      password: !values.password,
      invite: site.registration === "invite" && !values.invite,
    };
    setMissing(lacking);
    return Object.values(lacking).some(Boolean) ? null : values;
  };
  const blocked = attempt.kind !== null || cooling.waiting;
  return {
    email: {
      ...field("email"),
      value: email,
      type: (value: string) => {
        setEmail(value);
        typeEmail();
        hearAddress(stage, value);
      },
    },
    code: {
      ...field("code"),
      sent: codeMail.sent,
      wait: codeMail.seconds,
      send: (event: { preventDefault: () => void }) => {
        event.preventDefault();
        const to = address();
        setEmail(refs.email.current?.value ?? email);
        setMissing((now) => ({ ...now, email: !to }));
        if (!to || blocked || codeMail.seconds > 0) return;
        attempt.run("sendCode", () => sendCode(to), {
          onFail: (error) => {
            if (error instanceof ApiError && error.status === 429)
              codeMail.note(to, false, error.retryAfter ?? resendAfter);
            stage.hear({ type: "bad" });
          },
        });
      },
    },
    password: field("password"),
    invite: {
      ...field("invite"),
      start: invite.start,
      fromLink: invite.fromLink && !done.includes("invite") && !invite.edited,
      type: () => {
        typeInvite();
        invite.edit(refs.invite.current?.value ?? "");
      },
    },
    working,
    blocked,
    // a failure no field stands for (a limit, the terms, the human check, a site without mail) is the form's to say; the
    // minute between codes is the send button's
    problem:
      failed && !fieldSaid && !Object.values(refusedAt).some(Boolean) && !waitedOut(attempt.failure?.kind, failed)
        ? errors.message(cooling.shown ?? failed)
        : "",
    submit: () => {
      const values = read();
      if (!values || blocked) return;
      const body: Schemas["RegisterRequest"] = {
        email: values.email,
        password: values.password,
        invite_code: values.invite || undefined,
        email_code: site.email_verification ? values.code : undefined,
        consent,
      };
      attempt.run("register", () => register(body), {
        onFail: (error) => {
          if (unanswered(error)) onOutcome("unknown");
          else stage.hear({ type: "bad" });
          if (error instanceof ApiError && error.code === "consent_required") reloadLegal();
        },
      });
    },
  };
}

// useInviteStart is the code the field starts with: the invite link's, which is kept for 30 days, or one kept from an
// earlier visit. Clearing the field forgets it.
function useInviteStart() {
  const link = useLoginNavigation().search.invite ?? "";
  const [start] = useState(() => {
    if (link) keepInvite(link);
    return link || keptInvite();
  });
  const [edited, setEdited] = useState(false);
  return {
    start,
    fromLink: start !== "",
    edited,
    edit: (value: string) => {
      setEdited(true);
      if (!value.trim()) keepInvite("");
    },
  };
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
