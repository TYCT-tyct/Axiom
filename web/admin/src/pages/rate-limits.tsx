import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, readForm, useErrors, useSession } from "@axiom/app";
import {
  ActionButton,
  Card,
  Cluster,
  DataState,
  EmptyState,
  Field,
  ForbiddenState,
  FormError,
  Grid,
  PageHead,
  Select,
  Stack,
  Table,
  Td,
  useFormat,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog } from "../change";
import en from "../locales/en/rate-limits";
import settingWords from "../locales/settings";
import zh from "../locales/zh/rate-limits";
import { Code, Head, PageBody } from "../parts";
import { type RateTarget, rateLimitQuery, rateTargets } from "../policy-queries";
import { PageScope, useCardScope, usePageScope } from "../setting-rows";

// The scope label of the card is a word of the settings.
export const messages = {
  zh: { rateLimits: zh, scope: settingWords.zh.scope },
  en: { rateLimits: en, scope: settingWords.en.scope },
};

export default function RateLimits() {
  const { t } = useTranslation();
  const allowed = can(useSession(), "sites.manage");
  const reach = usePageScope("platform");
  return (
    <PageBody>
      <PageHead title={t("shell.nav.rateLimits")} scope={reach} />
      {allowed ? (
        <PageScope.Provider value="platform">
          <Lookup />
        </PageScope.Provider>
      ) : (
        <ForbiddenState />
      )}
    </PageBody>
  );
}

const ids = {
  tier: /^tier_[0-9a-hjkmnp-tv-z]{26}$/,
  account: /^acct_[0-9a-hjkmnp-tv-z]{26}$/,
  key: /^key_[0-9a-hjkmnp-tv-z]{26}$/,
};

function Lookup() {
  const { t } = useTranslation();
  const cardScope = useCardScope("platform");
  const [selected, setSelected] = useState<RateTarget>();
  const [invalid, setInvalid] = useState(false);
  return (
    <>
      <Card title={t("rateLimits.cardTitle")} lede={t("rateLimits.cardLede")} scope={cardScope}>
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
      </Card>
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
      <Card title={t("rateLimits.allowance")} layout="flush">
        <Table label={t("rateLimits.allowance")}>
          <Head
            cols={[
              [t("rateLimits.id"), { main: true }],
              t("rateLimits.target"),
              [t("rateLimits.own"), { align: "end" }],
              [t("rateLimits.effective"), { align: "end" }],
            ]}
            action
          />
          <tbody>
            <tr>
              <Td main>
                <Code>{path.id}</Code>
              </Td>
              <Td>{t(`rateLimits.targets.${path.target}`)}</Td>
              <Td align="end">{count(view.requests)}</Td>
              <Td align="end">{count(view.effective_requests)}</Td>
              <Td actions>
                <ActionButton size="sm" onClick={() => setEditing("edit")}>
                  {t("rateLimits.edit")}
                </ActionButton>
                <ActionButton
                  size="sm"
                  variant="gho"
                  disabled={view.requests == null}
                  onClick={() => setEditing("remove")}
                >
                  {t("rateLimits.remove")}
                </ActionButton>
              </Td>
            </tr>
          </tbody>
        </Table>
      </Card>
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
