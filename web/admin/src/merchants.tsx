import { type AdminSchemas, ApiError, adminApi, unwrapChange } from "@axiom/api";
import { SettingRow } from "@axiom/boards/ds";
import { ActionButton, Cluster, DataState, EmptyState, Stack, StatusDot, Tag, Text } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, useSnapshot } from "./change";
import { MerchantFields } from "./merchant-form";
import { Facts, NewButton } from "./parts";
import { readMerchant } from "./payment-read";
import { merchantsQuery } from "./queries";
import { SettingsCard } from "./setting-rows";

type Merchant = AdminSchemas["Merchant"];

export function MerchantsCard({ siteId, currency }: { siteId: AdminSchemas["SiteId"]; currency: string }) {
  const { t } = useTranslation();
  const query = useQuery(merchantsQuery(siteId));
  if (query.error instanceof ApiError && query.error.status === 404) {
    return <MerchantsUnavailable />;
  }
  return (
    <SettingsCard
      scope="site"
      title={t("settings.payments.merchants")}
      items={query.data?.data?.length}
      actions={
        <NewButton permission="sites.manage" label={t("settings.payments.add")} inCard>
          {(close) => <MerchantDialog siteId={siteId} currency={currency} onClose={close} />}
        </NewButton>
      }
    >
      <DataState
        query={query}
        isEmpty={(list) => (list.data ?? []).length === 0}
        empty={
          <EmptyState compact title={t("settings.payments.empty")}>
            <p>{t("settings.payments.emptyBody")}</p>
          </EmptyState>
        }
      >
        {(list) => (
          <>
            {(list.data ?? []).map((merchant) => (
              <MerchantRow key={merchant.id} merchant={merchant} siteId={siteId} currency={currency} />
            ))}
          </>
        )}
      </DataState>
    </SettingsCard>
  );
}

// MerchantsUnavailable is what an older node, which has no merchant list operation, shows: the rest of the page works.
function MerchantsUnavailable() {
  const { t } = useTranslation();
  return (
    <Facts
      title={t("settings.payments.merchants")}
      rows={[[t("settings.payments.merchantsUnavailableLabel"), t("settings.payments.merchantsUnavailable")]]}
    />
  );
}

function MerchantRow({
  merchant,
  siteId,
  currency,
}: {
  merchant: Merchant;
  siteId: AdminSchemas["SiteId"];
  currency: string;
}) {
  const { t } = useTranslation();
  const [read, reload] = useSnapshot(merchant);
  const [edit, setEdit] = useState(false);
  const [test, setTest] = useState(false);
  const [disable, setDisable] = useState(false);
  return (
    <SettingRow
      title={
        <>
          {merchant.name ?? merchant.id ?? ""}
          {merchant.enabled ? null : <Tag>{t("settings.payments.disabled")}</Tag>}
        </>
      }
      detail={<MerchantDetails merchant={merchant} />}
    >
      <MerchantActions
        merchant={merchant}
        onTest={() => setTest(true)}
        onEdit={() => {
          // Take the current revision when the dialog opens, not the one from when this row first rendered.
          reload();
          setEdit(true);
        }}
        onDisable={() => setDisable(true)}
      />
      {edit ? (
        <MerchantDialog
          siteId={siteId}
          currency={currency}
          merchant={read}
          reload={reload}
          onClose={() => setEdit(false)}
        />
      ) : null}
      {test ? <TestDialog merchant={merchant} onClose={() => setTest(false)} /> : null}
      {disable ? <DisableDialog merchant={merchant} onClose={() => setDisable(false)} /> : null}
    </SettingRow>
  );
}

function MerchantActions({
  merchant,
  onTest,
  onEdit,
  onDisable,
}: {
  merchant: Merchant;
  onTest: () => void;
  onEdit: () => void;
  onDisable: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Cluster>
      <ActionButton size="sm" onClick={onTest}>
        {t("settings.payments.test")}
      </ActionButton>
      <ActionButton size="sm" onClick={onEdit}>
        {t("settings.payments.editMerchant")}
      </ActionButton>
      {merchant.enabled ? (
        <ActionButton size="sm" variant="gho" onClick={onDisable}>
          {t("settings.payments.disable")}
        </ActionButton>
      ) : null}
    </Cluster>
  );
}

// MerchantDetails is the row's one line, as the design writes a merchant (adPg_s_pay): its channel, the methods it offers,
// its currency, how long an order stays payable and whether a refund goes back the way it came.
function MerchantDetails({ merchant }: { merchant: Merchant }) {
  const { t } = useTranslation();
  const ttl = merchant.ttl_seconds ?? 0;
  const methods = (merchant.methods ?? []).filter((method) => method.enabled !== false).map((method) => method.method);
  const kind = merchant.kind ?? "";
  return [
    t(`settings.payments.kinds.${kind}`, { defaultValue: kind }),
    methods.length ? methods.join(t("settings.payments.methodsJoin")) : t("settings.payments.noMethods"),
    merchant.currency,
    ttl % 60 === 0
      ? t("settings.payments.ttlMinutes", { count: ttl / 60 })
      : t("settings.payments.ttlSeconds", { count: ttl }),
    merchant.refund_enabled ? t("settings.payments.refundBack") : undefined,
  ]
    .filter(Boolean)
    .join(t("settings.payments.detailsJoin"));
}

function MerchantDialog({
  siteId,
  currency,
  merchant,
  reload,
  onClose,
}: {
  siteId: AdminSchemas["SiteId"];
  currency: string;
  merchant?: Merchant;
  reload?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={merchant ? `merchant:${merchant.id}` : `merchant-new:${siteId}`}
      title={t(merchant ? "settings.payments.editMerchant" : "settings.payments.add")}
      intro={<p>{t("settings.payments.merchantIntro")}</p>}
      action={t("settings.payments.saveMerchant")}
      reload={reload}
      fields={(error) => <MerchantFields merchant={merchant} currency={currency} error={error} />}
      read={(values) =>
        readMerchant(values, merchant, {
          name: t("settings.payments.invalidName"),
          number: t("settings.payments.invalidNumber"),
          settings: t("settings.payments.invalidSettings"),
          secret: t("settings.payments.invalidSecret"),
          amount: t("settings.payments.invalidAmount", { currency: values.currency ?? currency }),
          fee: t("settings.payments.invalidFee"),
          range: t("settings.payments.invalidRange"),
          methods: t("settings.payments.invalidMethods"),
        })
      }
      send={(input, { reason, key }) =>
        unwrapChange(
          merchant
            ? adminApi.PUT("/api/admin/v1/payments/merchants/{merchant_id}", {
                params: { path: { merchant_id: merchant.id ?? "" }, header: { "Idempotency-Key": key } },
                body: { merchant: input, reason },
              })
            : adminApi.POST("/api/admin/v1/payments/merchants", {
                params: { header: { "Idempotency-Key": key } },
                body: { site_id: siteId, merchant: input, reason },
              }),
        )
      }
      done={(saved) => <p>{t("settings.payments.merchantSaved", { name: saved.name ?? "" })}</p>}
      onClose={onClose}
    />
  );
}

function TestDialog({ merchant, onClose }: { merchant: Merchant; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`merchant-test:${merchant.id}`}
      title={t("settings.payments.testTitle", { name: merchant.name ?? merchant.id })}
      intro={<p>{t("settings.payments.testIntro")}</p>}
      action={t("settings.payments.runTest")}
      verdict
      read={() => ({})}
      send={(_, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/payments/merchants/{merchant_id}/tests", {
            params: { path: { merchant_id: merchant.id ?? "" }, header: { "Idempotency-Key": key } },
            body: { reason },
          }),
        )
      }
      done={(result) => <MerchantTestResult status={result.status ?? "failed"} />}
      onClose={onClose}
    />
  );
}

const testTone = { accepted: "ok", rejected: "bad", failed: "bad", disabled: "warn", unsupported: "warn" } as const;

// MerchantTestResult leads with the verdict, so a failed test reads as one before its explanation is read.
function MerchantTestResult({ status }: { status: keyof typeof testTone }) {
  const { t } = useTranslation();
  return (
    <Stack gap={4}>
      <Text as="div" medium>
        <StatusDot tone={testTone[status]}>{t(`settings.payments.outcome.${status}`)}</StatusDot>
      </Text>
      <Text as="p" size="sm" tone="muted">
        {t(`settings.payments.status.${status}`)}
      </Text>
    </Stack>
  );
}

function DisableDialog({ merchant, onClose }: { merchant: Merchant; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`merchant-disable:${merchant.id}`}
      title={t("settings.payments.disable")}
      intro={<p>{t("settings.payments.disableIntro", { name: merchant.name ?? merchant.id })}</p>}
      diff={[
        {
          label: merchant.name ?? merchant.id ?? "",
          before: t("settings.payments.enabled"),
          after: t("settings.payments.disabled"),
        },
      ]}
      action={t("settings.payments.disable")}
      danger
      read={() => ({})}
      send={(_, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/payments/merchants/{merchant_id}/disable", {
            params: { path: { merchant_id: merchant.id ?? "" }, header: { "Idempotency-Key": key } },
            body: { reason },
          }),
        )
      }
      done={() => <p>{t("settings.payments.disabledNow")}</p>}
      onClose={onClose}
    />
  );
}
