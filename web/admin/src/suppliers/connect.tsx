import { type AdminSchemas, adminApi, unwrap, unwrapChange } from "@axiom/api";
import { readForm, useErrors } from "@axiom/app";
import { ActionButton, Cluster, Dialog, Field, FormError, SegmentedControl, Stack, Text } from "@axiom/ui";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, isProblem, type Problem } from "../change";
import { Code } from "../parts";
import { LoginFields, readLogin } from "./login-fields";
import { RelayGroups } from "./relay-groups";
import { detectRefusalOf } from "./wizard-input";

type Detection = AdminSchemas["Detection"];
type LoginPart = AdminSchemas["LoginField"];

// The relay way of 添加上游账号, in three steps after the cards: the address, which the server probes and stores
// nothing of, saying what system it runs and what login that kind needs; the account and the login, which is the change
// that connects; and, once the sync has read the site, its groups to take in (relay-groups.tsx). step(n) is the
// wizard's line for the nth of them, with its way back.
export function ConnectDialog({ step, onClose }: { step: (at: number) => ReactNode; onClose: () => void }) {
  const [detection, setDetection] = useState<Detection | null>(null);
  // The account the second step made: set by its request, read when its dialog closes, so a ref and not state.
  const made = useRef<string | undefined>(undefined);
  const [created, setCreated] = useState<string>();
  if (created) return <RelayGroups supplierId={created} step={step(3)} onClose={onClose} />;
  return detection?.kind ? (
    <CreateDialog
      detection={detection}
      step={step(2)}
      onMade={(id) => {
        made.current = id;
      }}
      onClose={() => (made.current ? setCreated(made.current) : onClose())}
    />
  ) : (
    <DetectDialog header={step(1)} detection={detection} onDetected={setDetection} onClose={onClose} />
  );
}

function DetectDialog({
  header,
  detection,
  onDetected,
  onClose,
}: {
  header?: ReactNode;
  detection: Detection | null;
  onDetected: (detection: Detection) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  const [missing, setMissing] = useState(false);
  const detect = useMutation({
    mutationFn: async (origin: string) => {
      const sent = await adminApi.POST("/api/admin/v1/suppliers/detections", { body: { origin } });
      // A refused probe is told apart by the server's words, which are all its 422s carry (detectRefusalOf).
      const refusal = sent.response.status === 422 ? detectRefusalOf(sent.error?.error?.message) : undefined;
      if (refusal) throw new DetectRefusal(refusal);
      return unwrap(Promise.resolve(sent));
    },
    onSuccess: onDetected,
  });
  return (
    <Dialog title={t("upstream.add")} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const origin = (readForm(event.currentTarget).origin ?? "").trim().replace(/\/+$/, "");
          setMissing(!/^https:\/\//i.test(origin));
          if (/^https:\/\//i.test(origin) && !detect.isPending) {
            detect.mutate(origin);
          }
        }}
      >
        <Stack>
          {header}
          <Text tone="muted">{t("suppliers.connect.detectIntro")}</Text>
          {detect.isError || missing ? (
            <FormError>
              {missing
                ? t("suppliers.connect.originInvalid")
                : detect.error instanceof DetectRefusal
                  ? t(`suppliers.connect.refusals.${detect.error.kind}`)
                  : errors.message(detect.error)}
            </FormError>
          ) : null}
          {detection && !detection.kind ? <FormError>{t("suppliers.connect.unrecognised")}</FormError> : null}
          <Field
            label={t("suppliers.connect.origin")}
            hint={t("suppliers.connect.originHint")}
            name="origin"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            maxLength={255}
            error={errors.field(detect.error, "origin")}
          />
          <Cluster justify="end">
            <ActionButton onClick={onClose}>{t("cancel", { ns: "common" })}</ActionButton>
            <ActionButton variant="pri" type="submit" pending={detect.isPending}>
              {t("suppliers.connect.detect")}
            </ActionButton>
          </Cluster>
        </Stack>
      </form>
    </Dialog>
  );
}

type Create = Omit<AdminSchemas["SupplierCreate"], "reason">;

function CreateDialog({
  detection,
  step,
  onMade,
  onClose,
}: {
  detection: Detection;
  step: ReactNode;
  onMade: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const kind = detection.kind ?? "";
  const modes = loginModes(detection.login_fields);
  const [mode, setMode] = useState(modes[0]);
  const fields = mode?.fields ?? detection.login_fields;
  const read = (values: Record<string, string>): Create | Problem => {
    const name = (values.name ?? "").trim();
    const account = (values.upstream_account ?? "").trim();
    const currency = (values.settlement_currency ?? "").trim().toUpperCase();
    const login = readLogin(values, fields, t("suppliers.connect.loginMissing"));
    if (!name || !account || !/^[A-Z]{3}$/.test(currency)) {
      return { problem: t("suppliers.connect.detailsInvalid") };
    }
    if (isProblem(login)) {
      return login;
    }
    return { name, kind, origin: detection.origin, upstream_account: account, settlement_currency: currency, login };
  };
  return (
    <ChangeDialog
      operation={"supplier-connect"}
      title={t("upstream.add")}
      intro={
        <>
          {step}
          <DetectedIntro detection={detection} />
        </>
      }
      action={t("suppliers.connect.submit")}
      fields={(error) => (
        <>
          {modes.length > 1 && mode ? (
            <SegmentedControl
              label={t("suppliers.connect.loginMode")}
              value={mode.key}
              options={modes.map((one) => ({ value: one.key, label: t(`suppliers.connect.modes.${one.key}`) }))}
              onChange={(key) => setMode(modes.find((one) => one.key === key))}
            />
          ) : null}
          <CreateFields error={error} fields={fields} name={new URL(detection.origin).hostname} />
        </>
      )}
      read={read}
      send={async (input, { reason, key }) => {
        const sent = await unwrapChange(
          adminApi.POST("/api/admin/v1/suppliers", {
            params: { header: { "Idempotency-Key": key } },
            body: { ...input, reason },
          }),
        );
        onMade(sent.data.id);
        return sent;
      }}
      done={() => null}
      toast={(supplier) => t("suppliers.connect.connecting", { name: supplier.name })}
      onClose={onClose}
    />
  );
}

function DetectedIntro({ detection }: { detection: Detection }) {
  const { t } = useTranslation();
  const kind = detection.kind ?? "";
  return (
    <>
      <Text>
        {t("suppliers.connect.detected", { kind })}
        {detection.generation ? ` · ${detection.generation}` : ""}
        {detection.detected_version ? ` · ${detection.detected_version}` : ""}
      </Text>
      <Text size="sm" tone="faint">
        <Code>{detection.origin}</Code>
      </Text>
      <Text>{t("suppliers.connect.auto")}</Text>
      {kind === "newapi" ? (
        <Text size="sm" tone="faint">
          {t("suppliers.connect.scopes")}
        </Text>
      ) : null}
    </>
  );
}

function CreateFields({ error, fields, name }: { error: unknown; fields: Detection["login_fields"]; name: string }) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <>
      <Field
        label={t("suppliers.connect.name")}
        hint={t("suppliers.connect.nameHint")}
        name="name"
        defaultValue={name}
        maxLength={200}
        autoComplete="off"
        error={errors.field(error, "name")}
      />
      <Field
        label={t("suppliers.connect.account")}
        hint={t("suppliers.connect.accountHint")}
        name="upstream_account"
        maxLength={254}
        autoComplete="off"
        spellCheck={false}
        error={errors.field(error, "upstream_account")}
      />
      <Field
        label={t("suppliers.connect.currency")}
        hint={t("suppliers.connect.currencyHint")}
        name="settlement_currency"
        maxLength={3}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="characters"
        error={errors.field(error, "settlement_currency")}
      />
      <LoginFields fields={fields} />
    </>
  );
}

// The ways a kind can be signed in to, from the parts it takes (Detection.login_fields): with tokens (a personal access
// token, or one that renews), or with the account's password. Only the parts of the way chosen are asked for.
const tokenParts: readonly LoginPart[] = ["access_token", "refresh_token", "access_token_expires_at"];
function loginModes(parts: readonly LoginPart[]) {
  const tokens = parts.filter((part) => tokenParts.includes(part));
  const password = parts.filter((part) => !tokenParts.includes(part));
  return [
    ...(tokens.length > 0 ? [{ key: "token" as const, fields: tokens }] : []),
    ...(password.length > 0 ? [{ key: "password" as const, fields: password }] : []),
  ];
}

// A probe the server refused for a reason the page words itself: the site did not answer, its address is refused, or
// its system's release cannot be connected.
class DetectRefusal extends Error {
  constructor(readonly kind: NonNullable<ReturnType<typeof detectRefusalOf>>) {
    super(kind);
  }
}
