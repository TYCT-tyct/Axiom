import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, readForm, useErrors, useSession } from "@axiom/app";
import { DataTable } from "@axiom/boards/ds";
import {
  ActionButton,
  Cluster,
  DataState,
  EmptyState,
  Field,
  ForbiddenState,
  FormError,
  Grid,
  Select,
  Stack,
  useFormat,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog } from "../change";
import en from "../locales/en/rate-limits";
import settingWords from "../locales/settings";
import zh from "../locales/zh/rate-limits";
import { Code, PageBody } from "../parts";
import { type RateTarget, rateLimitQuery, rateTargets } from "../policy-queries";
import { PageScope, SettingsCard, usePageScope } from "../setting-rows";
import { useSettingDrafts } from "../settings-drafts";
import { SettingsLayout } from "../settings-layout";

// The settings' words: the card's scope and the side column.
export const messages = {
  zh: { rateLimits: zh, ...settingWords.zh },
  en: { rateLimits: en, ...settingWords.en },
};

export default function RateLimits() {
  const { t } = useTranslation();
  const allowed = can(useSession(), "sites.manage");
  const reach = usePageScope("platform");
  return (
    <PageBody route="s-rate" title={t("shell.nav.rateLimits")} scope={reach}>
      {allowed ? (
        <PageScope.Provider value="platform">
          <Frame>
            <Lookup />
          </Frame>
        </PageScope.Provider>
      ) : (
        <ForbiddenState />
      )}
    </PageBody>
  );
}

// The page sits in the settings' frame, whose side column lists its cards and what was changed last; it has no rows
// to draft.
function Frame({ children }: { children: ReactNode }) {
  const drafts = useSettingDrafts<never>({ scope: "settings:rate-limits", saved: {}, writes: {} });
  return (
    <SettingsLayout drafts={drafts} page="rateLimits">
      {children}
    </SettingsLayout>
  );
}

const ids = {
  tier: /^tier_[0-9a-hjkmnp-tv-z]{26}$/,
  account: /^acct_[0-9a-hjkmnp-tv-z]{26}$/,
  key: /^key_[0-9a-hjkmnp-tv-z]{26}$/,
};

function Lookup() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<RateTarget>();
  const [invalid, setInvalid] = useState(false);
  return (
    <>
      <SettingsCard scope="platform" title={t("rateLimits.cardTitle")} lede={t("rateLimits.cardLede")}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const { target, id } = readForm(event.currentTarget);
            const scope = rateTargets.find((value) => value === target);
            const trimmed = id?.trim();
            const valid = scope && trimmed && ids[scope].test(trimmed);
            setInvalid(!valid);
            setSelected(valid ? { target: scope, id: trimmed } : undefined);
          }}
        >
          <Stack>
            <Grid min="16rem">
              <Select
                name="target"
                label={t("rateLimits.target")}
                options={rateTargets.map((value) => ({ value, label: t(`rateLimits.targets.${value}`) }))}
              />
              <Field
                name="id"
                label={t("rateLimits.id")}
                hint={t("rateLimits.idHint")}
                autoComplete="off"
                spellCheck={false}
                maxLength={31}
              />
            </Grid>
            {invalid ? <FormError>{t("rateLimits.invalidId")}</FormError> : null}
            <Cluster>
              <ActionButton variant="pri" type="submit">
                {t("rateLimits.lookup")}
              </ActionButton>
            </Cluster>
          </Stack>
        </form>
      </SettingsCard>
      {selected ? (
        <Allowance key={`${selected.target}/${selected.id}`} path={selected} />
      ) : (
        <EmptyState title={t("rateLimits.empty")} />
      )}
    </>
  );
}

function Allowance({ path }: { path: RateTarget }) {
  const { t } = useTranslation();
  const query = useQuery(rateLimitQuery(path));
  return (
    <DataState
      query={query}
      isEmpty={(view) => view.effective_requests === undefined}
      empty={<EmptyState title={t("rateLimits.unavailable")} />}
    >
      {(view) => <Current path={path} view={view} />}
    </DataState>
  );
}

function Current({ path, view }: { path: RateTarget; view: AdminSchemas["RateLimitView"] }) {
  const { t } = useTranslation();
  const format = useFormat();
  const [editing, setEditing] = useState<"edit" | "remove">();
  const count = (value: number | null | undefined) =>
    value == null ? t("rateLimits.inherits") : value === 0 ? t("rateLimits.unlimited") : format.number(value);
  return (
    <>
      <SettingsCard scope="platform" title={t("rateLimits.allowance")} layout="flush" lines={1}>
        <DataTable
          label={t("rateLimits.allowance")}
          rows={[view]}
          rowKey={() => path.id}
          columns={[
            { key: "object", header: t("rateLimits.col.object"), cell: () => <Code>{path.id}</Code> },
            { key: "type", header: t("rateLimits.col.type"), cell: () => t(`rateLimits.targets.${path.target}`) },
            { key: "override", header: t("rateLimits.own"), align: "end", cell: (row) => count(row.requests) },
            {
              key: "rate",
              header: t("rateLimits.col.perMinute"),
              align: "end",
              cell: (row) => count(row.effective_requests),
            },
            {
              key: "actions",
              header: "",
              align: "end",
              cell: (row) => (
                <Cluster justify="end">
                  <ActionButton size="sm" onClick={() => setEditing("edit")}>
                    {t("rateLimits.edit")}
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="gho"
                    disabled={row.requests == null}
                    onClick={() => setEditing("remove")}
                  >
                    {t("rateLimits.remove")}
                  </ActionButton>
                </Cluster>
              ),
            },
          ]}
        />
      </SettingsCard>
      {editing === "edit" ? <Edit path={path} own={view.requests} onClose={() => setEditing(undefined)} /> : null}
      {editing === "remove" ? <Remove path={path} own={view.requests} onClose={() => setEditing(undefined)} /> : null}
    </>
  );
}

const put = (path: RateTarget, requests: number | null, { key, reason }: { key: string; reason: string }) =>
  unwrapChange(
    adminApi.PUT("/api/admin/v1/rate-limits/{target}/{id}", {
      params: { path, header: { "Idempotency-Key": key } },
      body: { requests, reason },
    }),
  );

function Edit({ path, own, onClose }: { path: RateTarget; own?: number | null; onClose: () => void }) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <ChangeDialog
      operation={`rate-limit:${path.target}:${path.id}`}
      title={t("rateLimits.editTitle")}
      action={t("rateLimits.save")}
      intro={<Code>{path.id}</Code>}
      fields={(error) => (
        <Field
          name="requests"
          label={t("rateLimits.own")}
          hint={t("rateLimits.hint")}
          inputMode="numeric"
          defaultValue={own ?? ""}
          error={errors.field(error, "requests")}
        />
      )}
      read={({ requests }) => {
        const raw = requests?.trim() ?? "";
        if (!raw) return null;
        const value = Number(raw);
        return /^\d+$/.test(raw) && value <= 1_000_000_000 ? value : { problem: t("rateLimits.invalid") };
      }}
      send={(requests, { key, reason }) => put(path, requests, { key, reason })}
      done={() => <p>{t("rateLimits.saved")}</p>}
      toast={() => t("rateLimits.saved")}
      // the inverse of a limit is the one it replaced
      undo={(_, context) => put(path, own ?? null, context)}
      onClose={onClose}
    />
  );
}

// Remove drops the limit set on the object, so it follows the one above it again; putting the old number back undoes it.
function Remove({ path, own, onClose }: { path: RateTarget; own?: number | null; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`rate-limit:${path.target}:${path.id}:remove`}
      title={t("rateLimits.remove")}
      action={t("rateLimits.remove")}
      intro={<Code>{path.id}</Code>}
      diff={[
        {
          label: t("rateLimits.own"),
          before: own === undefined || own === null ? "" : String(own),
          after: t("rateLimits.inherits"),
        },
      ]}
      read={() => ({})}
      send={(_, context) => put(path, null, context)}
      done={() => <p>{t("rateLimits.removed")}</p>}
      toast={() => t("rateLimits.removed")}
      undo={(_, context) => put(path, own ?? null, context)}
      onClose={onClose}
    />
  );
}
