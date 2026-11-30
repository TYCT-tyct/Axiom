import { consoleApi, type Schemas, unwrap, unwrapEmpty } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { Dialog } from "@axiom/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "./confirm-dialog";
import { KeyForm } from "./key-form";

// The management keys page's two dialogs. They change the same keys as the keys page, so a change makes every list of
// keys ask again.
function useRefreshKeys() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [accountKey, "keys"] });
}

// CreateManagementKeyDialog makes a management key: a name, an expiry it must have, and what it caps the keys it makes
// at. It has no workspace or routing preset, and the contract's disabled switch is a change's, not a new key's.
export function CreateManagementKeyDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (key: Schemas["CreatedKey"]) => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefreshKeys();
  const create = useMutation({
    mutationFn: (body: Schemas["KeyCreate"]) => unwrap(consoleApi.POST("/api/console/v1/keys", { body })),
    onSuccess: async (created) => {
      await refresh();
      onCreated(created);
    },
  });
  return (
    <Dialog title={t("keys.management.create")} onClose={onClose}>
      <KeyForm
        kind="management"
        pending={create.isPending}
        error={create.error}
        onCancel={onClose}
        onSubmit={({ disabled: _disabled, ...body }) => create.mutate({ ...body, kind: "management" })}
      />
    </Dialog>
  );
}

// RevokeManagementKeyDialog deletes a management key for good: the scripts that use it lose their access at once.
export function RevokeManagementKeyDialog({ apiKey, onClose }: { apiKey: Schemas["Key"]; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefreshKeys();
  const revoke = useMutation({
    mutationFn: () =>
      unwrapEmpty(consoleApi.DELETE("/api/console/v1/keys/{key_id}", { params: { path: { key_id: apiKey.id } } })),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title={t("keys.management.revoke.title")}
      body={t("keys.management.revoke.body", { name: apiKey.name })}
      confirm={t("keys.management.revoke.confirm")}
      action={revoke}
      onClose={onClose}
    />
  );
}
