import type { Schemas } from "@axiom/api";
import {
  Button,
  Cluster,
  CodeBlock,
  CopyButton,
  Dialog,
  FormError,
  Stack,
  SubmitButton,
  Text,
  TextField,
} from "@axiom/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useErrors } from "./errors";
import { readForm } from "./forms";
import { QrCode } from "./qr";
import { useShowCodes } from "./recovery-codes";
import { claimSession, holdsIdentity, useAuth } from "./session";

type Change = Schemas["FactorChange"];

// A factor change replaces the session it was asked under before its answer is read, so its codes belong to the person
// who asked, claimed when the request starts; an answer that lands after another person signed in is dropped.
function useFactorCodes<TVariables>(change: (variables: TVariables) => Promise<Change>, onClose?: () => void) {
  const client = useQueryClient();
  const show = useShowCodes();
  return useMutation({
    mutationFn: change,
    onMutate: () => claimSession(client),
    onSuccess: (codes, _variables, claim) => {
      if (!claim || !holdsIdentity(client, claim.identity)) {
        return;
      }
      show(codes, claim.identity);
      onClose?.();
    },
  });
}

// Starting to enable asks for a new secret and opens the dialog that proves it; nothing is stored until it is proved.
export function useBeginTotp() {
  const { api } = useAuth();
  return useMutation({ mutationFn: api.beginTotpSetup });
}

// A new secret to add to an authenticator app: its QR code, and the key itself for typing in by hand, with a copy button
// when copyLabel names one.
function SecretToScan({
  setup,
  manual,
  copyLabel,
  inline,
}: {
  setup: Schemas["TotpSetup"];
  manual: string;
  copyLabel?: string;
  inline?: boolean;
}) {
  const { t } = useTranslation("common");
  const Layout = inline ? Stack : Cluster;
  return (
    <Layout gap={inline ? 12 : 16}>
      <QrCode compact={inline} value={setup.uri} label={t("security.setup.qr")} />
      <Stack gap={8}>
        <Text size="sm" tone="faint">
          {manual}
        </Text>
        <CodeBlock>{setup.secret}</CodeBlock>
        {copyLabel ? <CopyButton text={setup.secret} label={copyLabel} /> : null}
      </Stack>
    </Layout>
  );
}

// Enabling takes three steps in one dialog: scan the secret, prove it with the password and a code, keep the codes.
export function TotpSetupDialog({ setup, onClose }: { setup: Schemas["TotpSetup"]; onClose: () => void }) {
  return <TotpSetup setup={setup} onClose={onClose} />;
}

// Without a dialog the same confirmation form belongs to the admin's mandatory enrollment page.
export function TotpSetup({ setup, onClose }: { setup: Schemas["TotpSetup"]; onClose?: () => void }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const { api } = useAuth();
  const confirm = useFactorCodes(api.confirmTotpSetup, onClose);
  const form = (
    <Stack>
      {onClose && <Text tone="muted">{t("security.setup.scan")}</Text>}
      <SecretToScan
        setup={setup}
        inline={!onClose}
        manual={onClose ? t("security.setup.manual") : t("security.replace.manual")}
      />
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const { password = "", code = "" } = readForm(event.currentTarget);
          if (!confirm.isPending) {
            confirm.mutate({ secret: setup.secret, password, code: code.trim() });
          }
        }}
      >
        <Stack>
          {confirm.isError ? <FormError>{errors.message(confirm.error)}</FormError> : null}
          <TextField
            label={t("auth.password")}
            name="password"
            type="password"
            autoComplete="current-password"
            error={errors.field(confirm.error, "password")}
          />
          <TextField
            label={onClose ? t("security.setup.code") : t("auth.enroll.code")}
            placeholder={onClose ? undefined : "000000"}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            error={errors.field(confirm.error, "code")}
          />
          <Cluster justify="end">
            {onClose && (
              <Button size="md" onClick={onClose} disabled={confirm.isPending}>
                {t("cancel")}
              </Button>
            )}
            <SubmitButton pending={confirm.isPending} wide={!onClose}>
              {onClose ? t("security.setup.enable") : t("auth.enroll.bind")}
            </SubmitButton>
          </Cluster>
        </Stack>
      </form>
    </Stack>
  );
  return onClose ? (
    <Dialog title={t("security.setup.title")} onClose={onClose} dismissible={!confirm.isPending}>
      {form}
    </Dialog>
  ) : (
    form
  );
}

// Replacing the authenticator: scan the new secret, prove the factor in use with its code or an unused recovery code,
// and prove the new one with its code. The old one stops working the moment this succeeds, and the codes it makes are
// shown above the page like every factor change's.
export function ReplaceTotpDialog({ setup, onClose }: { setup: Schemas["TotpSetup"]; onClose: () => void }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const { api } = useAuth();
  const replace = useFactorCodes(api.replaceTotp, onClose);
  const [invalid, setInvalid] = useState<"current" | "code" | null>(null);
  return (
    <Dialog title={t("security.replace.title")} onClose={onClose} dismissible={!replace.isPending}>
      <Stack>
        <Text tone="muted">{t("security.replace.scan")}</Text>
        <SecretToScan
          setup={setup}
          manual={t("security.replace.manual")}
          copyLabel={t("security.replace.copySecret")}
        />
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const { current = "", code = "" } = readForm(event.currentTarget);
            const problem = current.trim() === "" ? "current" : /^\d{6}$/.test(code.trim()) ? null : "code";
            setInvalid(problem);
            if (!problem && !replace.isPending) {
              replace.mutate({ secret: setup.secret, current_code: current.trim(), code: code.trim() });
            }
          }}
        >
          <Stack>
            {replace.isError ? <FormError>{errors.message(replace.error)}</FormError> : null}
            <TextField
              label={t("security.replace.current")}
              name="current"
              autoComplete="one-time-code"
              error={
                invalid === "current"
                  ? t("security.replace.currentMissing")
                  : errors.field(replace.error, "current_code")
              }
            />
            <TextField
              label={t("security.replace.code")}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              error={invalid === "code" ? t("security.replace.codeInvalid") : errors.field(replace.error, "code")}
            />
            <Cluster justify="end">
              <Button size="md" onClick={onClose} disabled={replace.isPending}>
                {t("cancel")}
              </Button>
              <SubmitButton pending={replace.isPending}>{t("security.replace.confirm")}</SubmitButton>
            </Cluster>
          </Stack>
        </form>
      </Stack>
    </Dialog>
  );
}

export function RecoveryDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const { api } = useAuth();
  const regenerate = useFactorCodes(api.regenerateRecoveryCodes, onClose);
  return (
    <Dialog title={t("security.regenerate.title")} onClose={onClose} dismissible={!regenerate.isPending}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!regenerate.isPending) {
            regenerate.mutate({ code: (readForm(event.currentTarget).code ?? "").trim() });
          }
        }}
      >
        <Stack>
          <Text tone="muted">{t("security.regenerate.body")}</Text>
          {regenerate.isError ? <FormError>{errors.message(regenerate.error)}</FormError> : null}
          <TextField
            label={t("security.setup.code")}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            error={errors.field(regenerate.error, "code")}
          />
          <Cluster justify="end">
            <Button size="md" onClick={onClose} disabled={regenerate.isPending}>
              {t("cancel")}
            </Button>
            <SubmitButton pending={regenerate.isPending}>{t("security.regenerate.confirm")}</SubmitButton>
          </Cluster>
        </Stack>
      </form>
    </Dialog>
  );
}
