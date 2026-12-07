import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, SettingRow } from "@axiom/boards/ds";
import { SegmentedControl } from "@axiom/ui";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SupplierView } from "../queries";
import { takesBases } from "./base-price";
import { EndpointDrawer } from "./endpoint-drawer";
import { IntakeDialog } from "./intake-dialogs";
import { groupLabel, ModelNames } from "./model-names";
import { Unpriced } from "./unpriced";
import { modeOf } from "./upstream";

type Mode = AdminSchemas["SupplierIntakeMode"];
const rules = ["listed", "known", "names"] as const satisfies readonly Mode[];

// 模型 (上游的模型): the rule that decides which names the sync takes, the names whose cost wants a base price, and
// every name the account lists in its five states (model-names.tsx). A name with an endpoint opens it in a drawer, with
// its price lines, test, switch and precision.
export default function SupplierModelsTab({ detail, endpoint }: { detail: SupplierView; endpoint?: string }) {
  const session = useSession();
  const live = detail.supplier.status !== "removed";
  const manage = can(session, "suppliers.manage") && live;
  const rights = { suppliers: manage, catalog: can(session, "catalog.manage") && live };
  return (
    <>
      {detail.intake_rule && modeOf(detail.supplier) === "relay" ? <Rule detail={detail} manage={manage} /> : null}
      {manage && takesBases(detail.supplier) ? <Unpriced detail={detail} /> : null}
      <ModelNames detail={detail} rights={rights} />
      <Drawer detail={detail} endpoint={endpoint} />
    </>
  );
}

function Rule({ detail, manage }: { detail: SupplierView; manage: boolean }) {
  const { t } = useTranslation();
  const [to, setTo] = useState<Mode | null>(null);
  const rule = detail.intake_rule;
  if (!rule) return null;
  return (
    <AdminCard layout="rows">
      <SettingRow title={t("upstream.models.rule")} detail={t(`upstream.models.ruleNotes.${rule.mode}`)}>
        <SegmentedControl
          label={t("upstream.models.rule")}
          value={rule.mode}
          options={rules.map((value) => ({ value, label: t(`upstream.models.rules.${value}`) }))}
          onChange={(value) => (manage ? setTo(value) : undefined)}
        />
      </SettingRow>
      {to ? <IntakeDialog supplier={detail.supplier} rule={rule} to={to} onClose={() => setTo(null)} /> : null}
    </AdminCard>
  );
}

// The endpoint the address names, in its drawer; closing it takes the name out of the address.
function Drawer({ detail, endpoint }: { detail: SupplierView; endpoint?: string }) {
  const navigate = useNavigate();
  const { supplier } = detail;
  const opened = detail.endpoints?.find((one) => one.id === endpoint);
  if (!opened) return null;
  return (
    <EndpointDrawer
      supplier={supplier}
      endpoint={opened}
      line={groupLabel(detail.groups, opened.group_id)}
      onClose={() =>
        void navigate({ to: "/suppliers/$supplierId", params: { supplierId: supplier.id }, search: { tab: "models" } })
      }
    />
  );
}
