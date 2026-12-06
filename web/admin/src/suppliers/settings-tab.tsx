import { can, useSession } from "@axiom/app";
import { AdminCard, SettingRow } from "@axiom/boards/ds";
import { ActionButton, useFormat } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Time } from "../parts";
import type { SupplierView } from "../queries";
import { RemoveDialog, ReplaceLoginDialog, UnitValueDialog } from "./dialogs";
import { NativeBalance, SupplierState, UnitValue } from "./parts";
import { ReplaceCloudDialog } from "./supplier-dialogs";
import { modeOf } from "./upstream";

type Open = "login" | "unit" | "replace" | "remove";

// 设置 (adSupParts' acct): how Axiom reaches the channel and what its costs go by, and removing it; then what is known of
// it. A relay signs in and has its unit valued, a direct API goes by the provider's price list, a cloud platform has
// its credential.
export default function SettingsTab({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const { supplier } = detail;
  const manage = can(useSession(), "suppliers.manage") && supplier.status !== "removed";
  const removable = manage && supplier.status !== "removing";
  const [open, setOpen] = useState<Open | null>(null);
  const button = (to: Open, label: string, danger = false) =>
    manage ? (
      <ActionButton size="sm" variant={danger ? "dan" : undefined} onClick={() => setOpen(to)}>
        {label}
      </ActionButton>
    ) : null;
  const close = () => setOpen(null);
  return (
    <>
      <AdminCard title={t("upstream.settings.connection")}>
        <SettingRow
          title={t("suppliers.detail.kind")}
          detail={[supplier.kind, supplier.generation, supplier.detected_version].filter(Boolean).join(" · ")}
        >
          {null}
        </SettingRow>
        <Ways detail={detail} button={button} />
        <SettingRow title={t("upstream.settings.origin")} detail={supplier.origin}>
          {null}
        </SettingRow>
      </AdminCard>
      <Money detail={detail} button={button} />
      <AdminCard title={t("upstream.settings.account")}>
        <SettingRow title={t("upstream.settings.name")} detail={supplier.name}>
          {null}
        </SettingRow>
        <SettingRow title={t("suppliers.col.status")} detail={<SupplierState supplier={supplier} />}>
          {null}
        </SettingRow>
        {removable && (
          <SettingRow title={t("upstream.settings.remove")} detail={t("upstream.settings.removeNote")}>
            {button("remove", t("upstream.settings.removeAction"), true)}
          </SettingRow>
        )}
      </AdminCard>
      {open === "login" ? <ReplaceLoginDialog supplier={supplier} onClose={close} /> : null}
      {open === "unit" ? <UnitValueDialog supplier={supplier} onClose={close} /> : null}
      {open === "replace" ? <ReplaceCloudDialog supplier={supplier} onClose={close} /> : null}
      {open === "remove" ? <RemoveDialog supplier={supplier} onClose={close} /> : null}
    </>
  );
}

type Button = (to: Open, label: string, danger?: boolean) => React.ReactNode;

function Ways({ detail, button }: { detail: SupplierView; button: Button }) {
  const { t } = useTranslation();
  const { supplier } = detail;
  const regions = detail.credentials.filter((credential) => credential.region && credential.status !== "erased");
  switch (modeOf(supplier)) {
    case "direct":
      return (
        <>
          <SettingRow
            title={t("upstream.settings.keys")}
            detail={t("upstream.settings.keysNote", {
              count: detail.credentials.filter((c) => c.status !== "erased").length,
            })}
          >
            {null}
          </SettingRow>
        </>
      );
    case "cloud":
      return (
        <>
          <SettingRow
            title={t("upstream.settings.credential")}
            detail={t("upstream.settings.credentialNote", {
              account: supplier.cloud_account?.client_email ?? supplier.cloud_account?.project_id ?? supplier.kind,
              count: regions.length,
            })}
          >
            {button("replace", t("upstream.settings.replace"))}
          </SettingRow>
        </>
      );
    default:
      return (
        <>
          <SettingRow
            title={t("upstream.settings.login")}
            detail={t("upstream.settings.loginNote", { account: supplier.upstream_account })}
          >
            {button("login", t("upstream.settings.loginAction"))}
          </SettingRow>
        </>
      );
  }
}

function Money({ detail: { supplier }, button }: { detail: SupplierView; button: Button }) {
  const { t } = useTranslation();
  const format = useFormat();
  const mode = modeOf(supplier);
  return (
    <AdminCard title={t("upstream.settings.money")}>
      {mode === "relay" ? (
        <>
          <SettingRow
            title={t("upstream.settings.unit")}
            detail={
              supplier.unit_value === undefined ? t("upstream.settings.unitMissing") : <UnitValue supplier={supplier} />
            }
          >
            {button(
              "unit",
              t(supplier.unit_value === undefined ? "upstream.settings.unitAction" : "upstream.settings.unitAgain"),
            )}
          </SettingRow>
          <SettingRow title={t("suppliers.col.balance")} detail={<NativeBalance supplier={supplier} />}>
            {null}
          </SettingRow>
          <SettingRow title={t("suppliers.detail.observed")} detail={<Time at={supplier.balance_observed_at} />}>
            {null}
          </SettingRow>
          <SettingRow
            title={t("suppliers.detail.lowLine")}
            detail={supplier.low_balance_threshold ? format.decimal(supplier.low_balance_threshold) : "—"}
          >
            {null}
          </SettingRow>
        </>
      ) : (
        <SettingRow
          title={t("upstream.settings.costSource")}
          detail={t(mode === "cloud" ? "upstream.settings.costBill" : "upstream.settings.costList")}
        >
          {null}
        </SettingRow>
      )}
      <SettingRow title={t("suppliers.detail.currency")} detail={supplier.settlement_currency}>
        {null}
      </SettingRow>
    </AdminCard>
  );
}
