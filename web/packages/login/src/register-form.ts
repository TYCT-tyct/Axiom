import { ApiError, consoleApi, type Schemas, unwrap, unwrapEmpty } from "@axiom/api";
import { useErrors, useStartSession } from "@axiom/app";
import type { TFunction } from "i18next";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Attempt } from "./attempt";
import { type CodeMail, codeMailFor, normalAddress, secondsLeft, waitedOut } from "./code-mail";
import { keepInvite, keptInvite } from "./invite-memory";
import type { Stage } from "./login-frame";
import { fieldRefused, hearAddress } from "./login-parts";
import { useLoginNavigation } from "./navigation";
import { solveProof } from "./proof";
import { badEmail, badLength, unanswered, useCooldown, useMailLanguage } from "./request-state";

type Site = Schemas["Site"];

// What a registration led to when the page does not go on by itself (a session the answer set moves the gate): the
// account was made but its session could not be read, or the answer never came.
export type Outcome = "made" | "unknown";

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
type Fields = ReturnType<typeof useRegisterFields>;

const useFieldRefs = (): Record<Name, RefObject<HTMLInputElement | null>> => ({
  email: useRef(null),
  code: useRef(null),
  password: useRef(null),
  invite: useRef(null),
});

const refusedFields = (failed: unknown): Record<Name, boolean> => ({
  email: emailRefused(failed),
  code: codeRefused(failed),
  password: badLength(failed, "/password"),
  invite: inviteRefused(failed),
});

const missingWords = (t: TFunction<"login">): Record<Name, string> => ({
  email: t("auth.signIn.missingEmail"),
  code: t("auth.register.missingCode"),
  password: t("auth.signIn.missingPassword"),
  invite: t("auth.register.missingInvite"),
});

// What the form lacks: the address and the password always, the email code where the site verifies addresses, and the
// invite code where it registers by invitation only.
const lackingFields = (site: Site, values: Record<Name, string>): Record<Name, boolean> => ({
  email: !values.email,
  code: Boolean(site.email_verification) && !values.code,
  password: !values.password,
  invite: site.registration === "invite" && !values.invite,
});

// useRegisterFields holds the form's four fields and what each says: none typed, or the refusal about it, cleared when
// that field is edited and only for it.
function useRegisterFields(site: Site, attempt: Attempt) {
  const { t } = useTranslation("login");
  const errors = useErrors();
  const refs = useFieldRefs();
  const [email, setEmail] = useState("");
  const [missing, setMissing] = useState<Record<Name, boolean>>({
    email: false,
    code: false,
    password: false,
    invite: false,
  });
  const failed = attempt.failure ? attempt.failure.error : null;
  const [edited, setEdited] = useState<{ of: unknown; names: Name[] }>({ of: null, names: [] });
  const done = edited.of === failed ? edited.names : [];
  const refusedAt = refusedFields(failed);
  const missingText = missingWords(t);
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
  // takeAddress is the address as typed, which an autofill may have put in the box without the page hearing of it.
  const takeAddress = () => {
    setEmail(refs.email.current?.value ?? email);
    return (refs.email.current?.value ?? email).trim();
  };
  const read = () => {
    const values = {
      email: takeAddress(),
      code: (refs.code.current?.value ?? "").trim(),
      password: refs.password.current?.value ?? "",
      invite: (refs.invite.current?.value ?? "").trim(),
    };
    const lacking = lackingFields(site, values);
    setMissing(lacking);
    return Object.values(lacking).some(Boolean) ? null : values;
  };
  return {
    refs,
    email,
    setEmail,
    setMissing,
    failed,
    done,
    refusedAt,
    field,
    takeAddress,
    read,
    said: (["email", "code", "password", "invite"] as const).some((name) => said(name) !== ""),
  };
}

// useRegisterRequests is the two requests of the form. Neither is cancellable once sent: the code is mailed, and the
// registration sets the cookie.
function useRegisterRequests(
  site: Site,
  stage: Stage,
  attempt: Attempt,
  codeMail: ReturnType<typeof useCodeMail>,
  onOutcome: (outcome: Outcome) => void,
  reloadLegal: () => void,
) {
  const start = useStartSession();
  const language = useMailLanguage();
  const [working, setWorking] = useState(false);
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
  return {
    working,
    mailCode: (to: string) =>
      attempt.run("sendCode", () => sendCode(to), {
        onFail: (error) => {
          if (error instanceof ApiError && error.status === 429)
            codeMail.note(to, false, error.retryAfter ?? resendAfter);
          stage.hear({ type: "bad" });
        },
      }),
    register: (body: Schemas["RegisterRequest"]) =>
      attempt.run("register", () => register(body), {
        onFail: (error) => {
          if (unanswered(error)) onOutcome("unknown");
          else stage.hear({ type: "bad" });
          if (error instanceof ApiError && error.code === "consent_required") reloadLegal();
        },
      }),
  };
}

// useCodeField is the code's field and the button that mails it.
function useCodeField(
  fields: Fields,
  codeMail: ReturnType<typeof useCodeMail>,
  blocked: boolean,
  mailCode: (to: string) => void,
) {
  return {
    ...fields.field("code"),
    sent: codeMail.sent,
    wait: codeMail.seconds,
    send: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      const to = fields.takeAddress();
      fields.setMissing((now) => ({ ...now, email: !to }));
      if (!to || blocked || codeMail.seconds > 0) return;
      mailCode(to);
    },
  };
}

// useRegisterForm is the form's fields, the code's mail and its countdown, and the registration, whose answer is the
// session.
export function useRegisterForm(
  site: Site,
  stage: Stage,
  attempt: Attempt,
  consent: Schemas["LegalDocumentVersion"][] | undefined,
  onOutcome: (outcome: Outcome) => void,
  reloadLegal: () => void,
) {
  const errors = useErrors();
  const fields = useRegisterFields(site, attempt);
  const { field, failed, done, refusedAt } = fields;
  const codeMail = useCodeMail(fields.email);
  const cooling = useCooldown(attempt.failure?.kind === "register" ? failed : null);
  const invite = useInviteStart();
  const requests = useRegisterRequests(site, stage, attempt, codeMail, onOutcome, reloadLegal);
  const blocked = attempt.kind !== null || cooling.waiting;
  const code = useCodeField(fields, codeMail, blocked, requests.mailCode);
  const typeEmail = field("email").type;
  const typeInvite = field("invite").type;
  return {
    email: {
      ...field("email"),
      value: fields.email,
      type: (value: string) => {
        fields.setEmail(value);
        typeEmail();
        hearAddress(stage, value);
      },
    },
    code,
    password: field("password"),
    invite: {
      ...field("invite"),
      start: invite.start,
      fromLink: invite.fromLink && !done.includes("invite") && !invite.edited,
      type: () => {
        typeInvite();
        invite.edit(fields.refs.invite.current?.value ?? "");
      },
    },
    working: requests.working,
    blocked,
    // a failure no field stands for (a limit, the terms, the human check, a site without mail) is the form's to say; the
    // minute between codes is the send button's
    problem:
      failed && !fields.said && !Object.values(refusedAt).some(Boolean) && !waitedOut(attempt.failure?.kind, failed)
        ? errors.message(cooling.shown ?? failed)
        : "",
    submit: () => {
      const values = fields.read();
      if (!values || blocked) return;
      requests.register({
        email: values.email,
        password: values.password,
        invite_code: values.invite || undefined,
        email_code: site.email_verification ? values.code : undefined,
        consent,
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
