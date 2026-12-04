import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { ActionButton } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog } from "../change";
import { bulkActions } from "./upstream";

// 同步 beside an account's title: every part of a relay's sync made due now; what it changed shows in 对账 once it has
// run. Only a relay the sync runs for has it (bulkActions.sync).
export function SyncNow({ supplier }: { supplier: AdminSchemas["Supplier"] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!can(useSession(), "suppliers.manage") || !bulkActions.sync(supplier)) return null;
  return (
    <>
      <ActionButton icon="status" onClick={() => setOpen(true)}>
        {t("upstream.sync.now")}
      </ActionButton>
      {open ? (
        <ChangeDialog
          operation={`supplier-sync:${supplier.id}`}
          title={t("upstream.sync.nowTitle", { name: supplier.name })}
          intro={<p>{t("upstream.sync.nowBody")}</p>}
          action={t("upstream.sync.nowAction")}
          read={() => null}
          send={(_, { reason, key }) =>
            unwrapChange(
              adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/sync-requests", {
                params: { path: { supplier_id: supplier.id }, header: { "Idempotency-Key": key } },
                body: { reason },
              }),
            )
          }
          done={() => null}
          toast={() => t("upstream.sync.queued")}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
