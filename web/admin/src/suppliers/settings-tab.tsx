import { adminApi, unwrap } from "@axiom/api";
import { can, useErrors, useSession } from "@axiom/app";
import { AdminCard, SettingRow, SettingsFrame } from "@axiom/boards/ds";
import {
  ActionButton,
  DataState,
  lightCard,
  RailEntry,
  RailLink,
  RailNote,
  RailSection,
  RailTocItem,
  useFormat,
} from "@axiom/ui";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ListTime } from "../parts";
import { adminAuditQuery, type SupplierView } from "../queries";
import { say } from "../toasts";
import { RemoveDialog, ReplaceLoginDialog, UnitValueDialog } from "./dialogs";
import { NativeBalance, SupplierState, UnitValue } from "./parts";
import { ReplaceCloudDialog } from "./supplier-dialogs";
import { detectionOutcome, modeOf } from "./upstream";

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
    <SettingsFrame railLabel={t("rail.label")} rail={<AccountRail supplierId={supplier.id} />}>
      <AdminCard id="supplier-connection" title={t("upstream.settings.connection")}>
        <SettingRow
          title={t("suppliers.detail.kind")}
          detail={[supplier.kind, supplier.generation, supplier.detected_version].filter(Boolean).join(" · ")}
        >
          {manage && modeOf(supplier) === "relay" && <DetectAgain supplier={supplier} />}
        </SettingRow>
        <Ways detail={detail} button={button} />
        <SettingRow title={t("upstream.settings.origin")} detail={supplier.origin}>
          {null}
        </SettingRow>
      </AdminCard>
      <AdminCard id="supplier-models" title={t("upstream.detail.tabs.models")}>
        <SettingRow title={t("upstream.settings.mapping")} detail={t("upstream.settings.mappingNote")}>
          <ActionButton size="sm" asChild>
            <Link to="/suppliers/$supplierId" params={{ supplierId: supplier.id }} search={{ tab: "models" }}>
              {t("upstream.settings.mappingOpen")}
            </Link>
          </ActionButton>
        </SettingRow>
      </AdminCard>
      <Money detail={detail} button={button} />
      <AdminCard id="supplier-account" title={t("upstream.settings.account")}>
        <SettingRow title={t("upstream.settings.name")} detail={supplier.name}>
          {null}
        </SettingRow>
        <SettingRow title={t("suppliers.col.status")} detail={<SupplierState supplier={supplier} />}>
          {null}
        </SettingRow>
        {removable && (
          <SettingRow title={t("upstream.settings.remove")} detail={t("upstream.settings.removeNote")}>
            {button("remove", t("suppliers.remove.open"), true)}
          </SettingRow>
        )}
      </AdminCard>
      {open === "login" ? <ReplaceLoginDialog supplier={supplier} onClose={close} /> : null}
      {open === "unit" ? <UnitValueDialog supplier={supplier} onClose={close} /> : null}
      {open === "replace" ? <ReplaceCloudDialog supplier={supplier} onClose={close} /> : null}
      {open === "remove" ? <RemoveDialog supplier={supplier} onClose={close} /> : null}
    </SettingsFrame>
  );
}

function DetectAgain({ supplier }: { supplier: SupplierView["supplier"] }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const detect = useMutation({
    mutationFn: () =>
      unwrap(adminApi.POST("/api/admin/v1/suppliers/detections", { body: { origin: supplier.origin } })),
    onError: (error) => say(errors.message(error), { kind: "bad" }),
    onSuccess: (probe) => {
      const outcome = detectionOutcome(supplier, probe);
      if (outcome === "unrecognised") return say(t("suppliers.connect.unrecognised"), { kind: "bad" });
      say(t(`upstream.settings.${outcome}`, { kind: probe.kind, version: probe.detected_version || "—" }));
    },
  });
  return (
    <ActionButton size="sm" pending={detect.isPending} onClick={() => detect.mutate()}>
      {t("upstream.settings.detectAgain")}
    </ActionButton>
  );
}

function AccountRail({ supplierId }: { supplierId: string }) {
  const { t } = useTranslation();
  const allowed = can(useSession(), "audit.view");
  const filters = { target_kind: "supplier", target_id: supplierId };
  const audit = useInfiniteQuery({ ...adminAuditQuery(filters), enabled: allowed });
  const cards = [
    ["connection", t("upstream.settings.connection")],
    ["models", t("upstream.detail.tabs.models")],
    ["money", t("upstream.settings.money")],
    ["account", t("upstream.settings.account")],
  ] as const;
  return (
    <>
      <RailSection title={t("rail.page")} toc>
        {cards.map(([id, title]) => (
          <RailTocItem key={id} title={title} note="" changed={false} onClick={() => lightCard(`supplier-${id}`)} />
        ))}
      </RailSection>
      <RailSection title={t("rail.pending")}>
        <RailNote>{t("rail.none")}</RailNote>
      </RailSection>
      <RailSection title={t("rail.recent")}>
        {allowed ? (
          <>
            <DataState query={audit}>
              {(result) => {
                const entries = result.pages[0]?.data ?? [];
                return entries.length ? (
                  entries
                    .slice(0, 3)
                    .map((entry) => (
                      <RailEntry
                        key={entry.id}
                        title={entry.reason || entry.action || "—"}
                        detail={<ListTime at={entry.at} />}
                      />
                    ))
                ) : (
                  <RailNote>{t("rail.none")}</RailNote>
                );
              }}
            </DataState>
            <RailLink>
              <Link to="/audit" search={filters}>
                {t("rail.allChanges")}
              </Link>
            </RailLink>
          </>
        ) : (
          <RailNote>{t("rail.forbidden")}</RailNote>
        )}
      </RailSection>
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
        <SettingRow
          title={t("upstream.settings.keys")}
          detail={t("upstream.settings.keysNote", {
            count: detail.credentials.filter((c) => c.status !== "erased").length,
          })}
        >
          {null}
        </SettingRow>
      );
    case "cloud":
      return (
        <SettingRow
          title={t("upstream.settings.credential")}
          detail={t("upstream.settings.credentialNote", {
            account: supplier.cloud_account?.client_email ?? supplier.cloud_account?.project_id ?? supplier.kind,
            count: regions.length,
          })}
        >
          {button("replace", t("upstream.settings.replace"))}
        </SettingRow>
      );
    default:
      return (
        <SettingRow
          title={t("upstream.settings.login")}
          detail={t("upstream.settings.loginNote", { account: supplier.upstream_account })}
        >
          {button("login", t("suppliers.login.open"))}
        </SettingRow>
      );
  }
}

function Money({ detail: { supplier }, button }: { detail: SupplierView; button: Button }) {
  const { t } = useTranslation();
  const format = useFormat();
  const mode = modeOf(supplier);
  return (
    <AdminCard id="supplier-money" title={t("upstream.settings.money")}>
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
              t(supplier.unit_value === undefined ? "suppliers.unit.open" : "upstream.settings.unitAgain"),
            )}
          </SettingRow>
          <SettingRow title={t("suppliers.col.balance")} detail={<NativeBalance supplier={supplier} />}>
            {null}
          </SettingRow>
          <SettingRow title={t("suppliers.detail.observed")} detail={<ListTime at={supplier.balance_observed_at} />}>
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
