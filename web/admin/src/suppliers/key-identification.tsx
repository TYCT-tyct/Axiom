import { type AdminSchemas, adminApi, unwrap } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { ActionButton, Cluster, FormError, Text } from "@axiom/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

type Identification = AdminSchemas["KeyIdentification"];
type Lookup = { status: "pending" } | { status: "success"; data: Identification } | { status: "error"; error: unknown };

export function KeyIdentification({
  supplierId,
  groups,
  keys,
}: {
  supplierId: string;
  groups: readonly AdminSchemas["SupplierGroup"][];
  keys: readonly string[];
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  const current = useRef<AbortController>(null);
  const [lookup, setLookup] = useState<Lookup>();
  const value = keys.length === 1 ? keys[0] : undefined;
  useEffect(() => {
    setLookup(undefined);
    return () => current.current?.abort();
  }, [supplierId, value]);

  const valid = value !== undefined && value.length >= 8 && value.length <= 4096;
  const identify = async () => {
    if (!valid) return;
    const request = new AbortController();
    current.current = request;
    setLookup({ status: "pending" });
    try {
      const data = await unwrap(
        adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/key-identifications", {
          params: { path: { supplier_id: supplierId } },
          body: { key: value },
          signal: request.signal,
        }),
      );
      if (!request.signal.aborted) setLookup({ status: "success", data });
    } catch (error) {
      if (!request.signal.aborted) setLookup({ status: "error", error });
    }
  };

  const pending = lookup?.status === "pending";
  const groupId = lookup?.status === "success" ? lookup.data.group_id : undefined;
  if (keys.length > 1)
    return (
      <Text size="sm" tone="muted">
        {t("upstream.identifyKey.single")}
      </Text>
    );
  return (
    <>
      <Cluster>
        <ActionButton size="sm" onClick={identify} pending={pending} disabled={!valid}>
          {t("upstream.identifyKey.action")}
        </ActionButton>
        {pending ? <span role="status">{t("upstream.identifyKey.pending")}</span> : null}
      </Cluster>
      {lookup?.status === "success" ? (
        <div role="status">
          <Text size="sm">
            {groupId
              ? t("upstream.identifyKey.found", {
                  group: groups.find((group) => group.id === groupId)?.name ?? groupId,
                })
              : t("upstream.identifyKey.unlisted")}
          </Text>
        </div>
      ) : null}
      {lookup?.status === "error" ? <FormError>{errors.message(lookup.error)}</FormError> : null}
    </>
  );
}
