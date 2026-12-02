import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { LoadMore, useErrors } from "@axiom/app";
import {
  ActionButton,
  Card,
  CopyButton,
  DataState,
  DataTable,
  EmptyState,
  Field,
  Stack,
  Text,
  useFormat,
} from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNow } from "./approval-parts";
import { ChangeDialog } from "./change";
import type { Columns, Format } from "./list-table";
import { Code, NewButton, State, SubLine } from "./parts";
import { codeState, readCodeCreate } from "./registration-code-rules";
import { registrationCodesQuery } from "./registration-queries";

type RegistrationCode = AdminSchemas["RegistrationCode"];

const tones = { active: "good", used: "neutral", expired: "warn", revoked: "warn" } as const;

function codeColumns(
  t: TFunction,
  format: Format,
  now: number,
  revoke: (code: RegistrationCode) => void,
): Columns<RegistrationCode> {
  return [
    {
      key: "code",
      header: t("settings.registration.codes.col.code"),
      cell: (code) => (
        <>
          <Code title={code.id}>
            {code.prefix}
            {"…"}
          </Code>
          <SubLine>{code.note || "—"}</SubLine>
        </>
      ),
    },
    {
      key: "uses",
      header: t("settings.registration.codes.col.uses"),
      align: "end",
      cell: (code) =>
        `${format.number(code.uses)} / ${code.max_uses === undefined ? t("settings.registration.codes.unlimited") : format.number(code.max_uses)}`,
      sort: (code) => code.uses,
    },
    {
      key: "expires",
      header: t("settings.registration.codes.col.expires"),
      muted: true,
      cell: (code) =>
        code.expires_at === undefined
          ? t("settings.registration.codes.never")
          : format.dateTime(new Date(code.expires_at)),
      sort: (code) => (code.expires_at ? Date.parse(code.expires_at) : null),
    },
    {
      key: "created",
      header: t("settings.registration.codes.col.created"),
      muted: true,
      cell: (code) => format.dateTime(new Date(code.created_at)),
      sort: (code) => Date.parse(code.created_at),
    },
    {
      key: "state",
      header: t("settings.registration.codes.col.state"),
      cell: (code) => {
        const state = codeState(code, now);
        return <State tone={tones[state]}>{t(`settings.registration.codes.state.${state}`)}</State>;
      },
    },
    {
      key: "actions",
      header: t("settings.registration.codes.col.actions"),
      cell: (code) =>
        code.revoked ? null : (
          <ActionButton variant="gho" size="sm" onClick={() => revoke(code)}>
            {t("settings.registration.codes.revoke")}
          </ActionButton>
        ),
    },
  ];
}

// RegistrationCodes lists the site's registration codes, newest first, and makes and revokes them. A code is shown once,
// in the answer that made it; the list has only its first characters.
export function RegistrationCodes({ siteId }: { siteId: AdminSchemas["SiteId"] }) {
  const { t } = useTranslation();
  const format = useFormat();
  // a code's state follows the clock: one that expires while the page is open reads expired within 15 seconds
  const now = useNow();
  const [revoking, setRevoking] = useState<RegistrationCode>();
  const query = useInfiniteQuery(registrationCodesQuery(siteId));
  const rows = query.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <Card
      layout="flush"
      title={t("settings.pages.registration.codes")}
      lede={t("settings.pages.registration.codesLede")}
      actions={
        <NewButton permission="sites.manage" label={t("settings.registration.codes.create")}>
          {(close) => <CreateDialog siteId={siteId} onClose={close} />}
        </NewButton>
      }
    >
      <DataState
        query={query}
        isEmpty={() => rows.length === 0}
        empty={
          <EmptyState title={t("settings.registration.codes.empty.title")}>
            {t("settings.registration.codes.empty.body")}
          </EmptyState>
        }
      >
        {() => (
          <DataTable
            label={t("settings.pages.registration.codes")}
            columns={codeColumns(t, format, now, setRevoking)}
            rows={rows}
            rowKey={(code) => code.id}
          />
        )}
      </DataState>
      <LoadMore list={query} />
      {revoking ? <RevokeDialog siteId={siteId} code={revoking} onClose={() => setRevoking(undefined)} /> : null}
    </Card>
  );
}

// RevokeDialog stops one code from admitting more sign-ups. Nothing restores a revoked code, so it says so; people who
// already signed up with it keep their accounts.
function RevokeDialog({
  siteId,
  code,
  onClose,
}: {
  siteId: AdminSchemas["SiteId"];
  code: RegistrationCode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`revoke-registration-code:${code.id}`}
      title={t("settings.registration.codes.revokeTitle", { prefix: code.prefix })}
      intro={<p>{t("settings.registration.codes.revokeIntro")}</p>}
      warn={t("settings.registration.codes.revokeFinal")}
      action={t("settings.registration.codes.revoke")}
      danger
      read={() => ({})}
      send={(_, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/sites/{site_id}/registration/codes/{code_id}/revoke", {
            params: { path: { site_id: siteId, code_id: code.id }, header: { "Idempotency-Key": key } },
            body: { reason },
          }),
        )
      }
      done={() => <Text tone="muted">{t("settings.registration.codes.revoked")}</Text>}
      onClose={onClose}
    />
  );
}

function CreateDialog({ siteId, onClose }: { siteId: AdminSchemas["SiteId"]; onClose: () => void }) {
  const { t } = useTranslation();
  const words = {
    noteInvalid: t("settings.registration.codes.noteInvalid"),
    usesInvalid: t("settings.registration.codes.usesInvalid"),
    expiresInvalid: t("settings.registration.codes.expiresInvalid"),
  };
  return (
    <ChangeDialog
      operation={`create-registration-code:${siteId}`}
      title={t("settings.registration.codes.createTitle")}
      intro={<p>{t("settings.registration.codes.createIntro")}</p>}
      action={t("settings.registration.codes.create")}
      fields={(error) => <CreateFields error={error} />}
      read={(values) => readCodeCreate(values, words)}
      send={(input, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/sites/{site_id}/registration/codes", {
            params: { path: { site_id: siteId }, header: { "Idempotency-Key": key } },
            body: { ...input, reason },
          }),
        )
      }
      done={(made) => <Issued code={made} />}
      onClose={onClose}
    />
  );
}

function CreateFields({ error }: { error: unknown }) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <>
      <Field
        label={t("settings.registration.codes.note")}
        hint={t("settings.registration.codes.noteHint")}
        name="note"
        maxLength={100}
        autoComplete="off"
        error={errors.field(error, "note")}
      />
      <Field
        label={t("settings.registration.codes.maxUses")}
        hint={t("settings.registration.codes.maxUsesHint")}
        name="max_uses"
        inputMode="numeric"
        autoComplete="off"
        error={errors.field(error, "max_uses")}
      />
      <Field
        label={t("settings.registration.codes.expires")}
        hint={t("settings.registration.codes.expiresHint")}
        name="expires_at"
        type="datetime-local"
        error={errors.field(error, "expires_at")}
      />
    </>
  );
}

// Issued shows the new code the one time it is known. A replay of the same try answers without it.
function Issued({ code }: { code: RegistrationCode }) {
  const { t } = useTranslation();
  if (!code.code) {
    return <Text tone="muted">{t("settings.registration.codes.issuedGone")}</Text>;
  }
  return (
    <Stack>
      <Text tone="warn">{t("settings.registration.codes.issuedWarn")}</Text>
      <Field
        label={t("settings.registration.codes.issuedLabel")}
        readOnly
        value={code.code}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div>
        <CopyButton text={code.code} label={t("settings.registration.codes.copy")} />
      </div>
    </Stack>
  );
}
