import { ApiError, consoleApi, type Schemas, unwrap, unwrapEmpty } from "@axiom/api";
import { accountKey, useErrors, useReadSession, useSession } from "@axiom/app";
import DesktopProfile from "@axiom/boards/AxApp/regions/Profile";
import DesktopProfileEn from "@axiom/boards/AxApp/regions/Profile.en";
import DesktopProfileZh from "@axiom/boards/AxApp/regions/Profile.zh";
import PhoneProfile from "@axiom/boards/AxAppPhone/regions/Profile";
import PhoneProfileEn from "@axiom/boards/AxAppPhone/regions/Profile.en";
import PhoneProfileZh from "@axiom/boards/AxAppPhone/regions/Profile.zh";
import {
  Button,
  Cluster,
  DataState,
  Dialog,
  DrawerFacts,
  Field,
  FormError,
  Notice,
  Stack,
  SubmitButton,
  useFormat,
} from "@axiom/ui";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type MouseEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { boardPageStyle, makeBoardT } from "./account-board";
import "../locales/lazy/settings";

// 注销账号 (docs/domains/accounts.md「停用与注销」): the board's danger card on the settings page, and the dialog that
// shows the exact money the deactivation forfeits before the user confirms it. The amounts sent back are the ones shown,
// so the server refuses a deactivation of figures that moved (409), and the dialog reads them again.

const deactivationQuery = queryOptions({
  queryKey: [accountKey, "deactivation"],
  queryFn: ({ signal }) => unwrap(consoleApi.GET("/api/console/v1/account/deactivation", { signal })),
  staleTime: 0,
});

type Preview = Schemas["DeactivationPreview"];

export function DeactivationCard({ wide, english }: { wide: boolean; english: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const Region = wide ? DesktopProfile : PhoneProfile;
  const boardT = makeBoardT(
    english,
    wide ? DesktopProfileEn : PhoneProfileEn,
    wide ? DesktopProfileZh : PhoneProfileZh,
    {
      m32b60cb802: t("deactivation.title"),
      m99cda4403d: t("deactivation.body"),
      mf09d69b42a: "",
      ma48fa6108b: t("deactivation.action"),
    },
  );
  // The generated card's button has no handler of its own; its click reaches this wrapper.
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest("button")) setOpen(true);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the click comes from the card's own <button>
    // biome-ignore lint/a11y/useKeyWithClickEvents: a key on that button fires the same click
    <div onClick={onClick}>
      <Region
        t={boardT}
        values={{ pageStyle: boardPageStyle(wide, { last: true }), hideHead: true, hideMainCard: true }}
        rows={{ rows0: [] }}
      />
      {open ? <DeactivationDialog onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function DeactivationDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const preview = useQuery(deactivationQuery);
  const [changed, setChanged] = useState(false);
  return (
    <Dialog title={t("deactivation.dialogTitle")} onClose={onClose}>
      <DataState query={preview} compact>
        {(data) => (
          <DeactivationForm
            preview={data}
            changed={changed}
            onChanged={() => {
              setChanged(true);
              void preview.refetch();
            }}
            onClose={onClose}
          />
        )}
      </DataState>
    </Dialog>
  );
}

type Issue = "emailMismatch" | "passwordRequired" | "codeRequired";

// deactivationIssue is what the form says before it sends: the typed email must be the account's, ignoring case and
// surrounding space as the server does, the password is required, and so is a code when TOTP is on.
export function deactivationIssue(f: {
  email: string;
  password: string;
  code: string;
  totp: boolean;
  own: string;
}): Issue | null {
  if (f.email.trim().toLowerCase() !== f.own.toLowerCase()) return "emailMismatch";
  if (f.password === "") return "passwordRequired";
  if (f.totp && f.code.trim() === "") return "codeRequired";
  return null;
}

// useDeactivate sends the request. A 409 says the balance or the plan moved since the preview: the form says so and the
// balance is read again.
function useDeactivate(onChanged: () => void) {
  const client = useQueryClient();
  const read = useReadSession();
  return useMutation({
    mutationFn: (body: Schemas["DeactivationRequest"]) =>
      unwrapEmpty(consoleApi.POST("/api/console/v1/account/deactivation", { body })),
    // The cookie is cleared: reading the session again finds none, and the console goes to the sign-in page.
    onSuccess: () => read(),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        onChanged();
        void client.invalidateQueries({ queryKey: [accountKey, "balance"] });
      }
    },
  });
}

// What is forfeited, what the user owes, that it cannot be undone, and what stands in the way.
function DeactivationFacts({ preview }: { preview: Preview }) {
  const { t } = useTranslation();
  const format = useFormat();
  const debt = preview.balance.amount.startsWith("-");
  return (
    <>
      <p>{t("deactivation.warning")}</p>
      <DrawerFacts
        rows={[
          [
            t("deactivation.balance"),
            debt ? format.exact({ ...preview.balance, amount: "0" }) : format.exact(preview.balance),
          ],
          [t("deactivation.plan"), format.exact(preview.plan_remaining)],
        ]}
      />
      {debt ? (
        <p>
          {t("deactivation.debt", {
            amount: format.exact({ ...preview.balance, amount: preview.balance.amount.slice(1) }),
          })}
        </p>
      ) : null}
      <p>{t("deactivation.irreversible")}</p>
      {preview.blockers.length > 0 ? (
        <FormError>
          {t("deactivation.blocked")} {preview.blockers.map((b) => t(`deactivation.blockers.${b}`)).join(" ")}
        </FormError>
      ) : null}
    </>
  );
}

type Draft = { email: string; password: string; code: string };

// The three things the user types: their address again, their password and, with a second step on, its code.
function DeactivationFields({
  draft,
  onDraft,
  totp,
  blocked,
  email,
  passwordError,
}: {
  draft: Draft;
  onDraft: (draft: Draft) => void;
  totp: boolean;
  blocked: boolean;
  email: string;
  passwordError: string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Field
        label={t("deactivation.confirmEmail", { email })}
        type="email"
        autoComplete="off"
        value={draft.email}
        disabled={blocked}
        onChange={(event) => onDraft({ ...draft, email: event.target.value })}
      />
      <Field
        label={t("deactivation.password")}
        type="password"
        autoComplete="current-password"
        value={draft.password}
        disabled={blocked}
        onChange={(event) => onDraft({ ...draft, password: event.target.value })}
        error={passwordError}
      />
      {totp ? (
        <Field
          label={t("deactivation.code")}
          autoComplete="one-time-code"
          inputMode="numeric"
          value={draft.code}
          disabled={blocked}
          onChange={(event) => onDraft({ ...draft, code: event.target.value })}
        />
      ) : null}
    </>
  );
}

function DeactivationForm({
  preview,
  changed,
  onChanged,
  onClose,
}: {
  preview: Preview;
  changed: boolean;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  const session = useSession();
  const totp = session.totp_enabled ?? session.mfa_enabled;
  const [draft, setDraft] = useState<Draft>({ email: "", password: "", code: "" });
  const [issue, setIssue] = useState<Issue | null>(null);
  const deactivate = useDeactivate(onChanged);
  const blocked = preview.blockers.length > 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (deactivate.isPending || blocked) return;
    const { email, password, code } = draft;
    const found = deactivationIssue({ email, password, code, totp, own: session.user.email });
    setIssue(found);
    if (found) return;
    deactivate.mutate({
      confirm_email: email.trim(),
      current_password: password,
      ...(totp ? { code: code.trim() } : {}),
      balance: preview.balance.amount,
      plan_remaining: preview.plan_remaining.amount,
    });
  }

  const conflict = deactivate.error instanceof ApiError && deactivate.error.status === 409;
  const problem = issue
    ? t(`deactivation.${issue}`)
    : deactivate.isError && !conflict
      ? errors.message(deactivate.error)
      : null;

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap={16}>
        {changed || conflict ? <Notice>{t("deactivation.changed")}</Notice> : null}
        <DeactivationFacts preview={preview} />
        {problem ? <FormError>{problem}</FormError> : null}
        <DeactivationFields
          draft={draft}
          onDraft={setDraft}
          totp={Boolean(totp)}
          blocked={blocked}
          email={session.user.email}
          passwordError={errors.field(deactivate.error, "current_password")}
        />
        <Cluster justify="end" gap={8}>
          <Button onClick={onClose} disabled={deactivate.isPending}>
            {t("deactivation.cancel")}
          </Button>
          <SubmitButton pending={deactivate.isPending} disabled={blocked} variant="danger">
            {t("deactivation.submit")}
          </SubmitButton>
        </Cluster>
      </Stack>
    </form>
  );
}
