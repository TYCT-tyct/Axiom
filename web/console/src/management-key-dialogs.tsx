import type { Schemas } from "@axiom/api";
import { Dialog } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "./confirm-dialog";
import { useCreateKey, useDeleteKey } from "./key-dialogs";
import { KeyForm } from "./key-form";
import "./locales/lazy/keys";

// The management keys page's two dialogs. They change the same keys as the keys page, so they make the same requests.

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
  const create = useCreateKey((created) => onCreated(created));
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
  const revoke = useDeleteKey(apiKey.id, onClose);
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
