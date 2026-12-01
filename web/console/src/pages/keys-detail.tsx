import { consoleApi, type Schemas, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { Button, Cluster, Dialog, SettingRow, Stack, Text, useFormat } from "@axiom/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { KeyForm, useNewKeys, usePresetName } from "../key-form";
import { maskedKey } from "../parts";
import { useWorkspaces } from "../workspaces";
import { KeyUsage } from "./keys-usage";
import "../locales/lazy/keys";
import "../locales/lazy/routing";

type Key = Schemas["Key"];

// A key's settings, and the two things that end its use: switching it off, which can be undone, and deleting it, which
// cannot. The board draws a key's detail as a drawer whose editors it opens in JavaScript, which the region converter
// does not read (#747 C1), so the page keeps the console's dialog; what the drawer would say that the page can answer
// from the API — who made the key, when, when it was last used, how it spent the month — is read-only here, and the
// expiry is a setting of the form.
export function KeyDetailDialog({
  apiKey,
  onClose,
  onDelete,
  onSaved,
}: {
  apiKey: Key;
  onClose: () => void;
  onDelete: (key: Key) => void;
  // Every save, with the key as it was before it: the page keeps its undo offer only for the save that flipped the
  // switch, and drops it for any other.
  onSaved: (key: Key, before: Key) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const update = useMutation({
    // The request allowance is its own setting of the API (the key's other settings leave it alone), so a changed one is
    // saved first: the server's refusal of it, the likelier one, stops the save before anything else is written.
    mutationFn: async ({ rate, body }: { rate?: Schemas["KeyRateLimit"]; body: Schemas["KeySettings"] }) => {
      const params = { path: { key_id: apiKey.id } };
      if (rate) {
        await unwrap(consoleApi.PUT("/api/console/v1/keys/{key_id}/rate-limit", { params, body: rate }));
      }
      return unwrap(consoleApi.PUT("/api/console/v1/keys/{key_id}", { params, body }));
    },
    onSuccess: async (changed) => {
      onSaved(changed, apiKey);
      await queryClient.invalidateQueries({ queryKey: [accountKey, "keys"] });
      onClose();
    },
  });
  return (
    <Dialog title={t("keys.edit")} onClose={onClose}>
      <Stack gap={16}>
        <Facts apiKey={apiKey} />
        {apiKey.kind === "management" ? null : <KeyUsage apiKey={apiKey} />}
        <KeyForm
          apiKey={apiKey}
          pending={update.isPending}
          error={update.error}
          onCancel={onClose}
          // The contract replaces every setting it is given, the expiry among them (left out, it is removed); the preset
          // stays as it is unless another is chosen.
          onSubmit={({ workspace_id: _workspace, rate_requests, preset_id, ...body }) =>
            update.mutate({
              rate: rate_requests === apiKey.rate_requests ? undefined : { requests: rate_requests ?? null },
              body: preset_id && preset_id !== apiKey.preset_id ? { ...body, preset_id } : body,
            })
          }
        />
        <Cluster justify="end">
          <Button size="md" variant="danger" onClick={() => onDelete(apiKey)}>
            {t(apiKey.kind === "management" ? "keys.management.revokeNamed" : "keys.deleteNamed", {
              name: apiKey.name,
            })}
          </Button>
        </Cluster>
      </Stack>
    </Dialog>
  );
}

// Facts is what the page can read about a key without changing it, including the preset it is routed by and whether it
// is what a key made now would take (L3 in /home/ai/axiom-ops/design/console-gap.md): a default that moves on does not
// move the keys already made. A management key calls no model, so it has no preset.
function Facts({ apiKey }: { apiKey: Key }) {
  const { t } = useTranslation();
  const format = useFormat();
  const presetName = usePresetName();
  const newKeys = useNewKeys(useWorkspaces().scopeOf(apiKey.workspace_id));
  const moved = apiKey.preset_id !== undefined && newKeys.id !== undefined && newKeys.id !== apiKey.preset_id;
  const presetNote = newKeys.name
    ? t("routingPresets.key.notDefaultNamed", { name: newKeys.name })
    : t("routingPresets.key.notDefault");
  const facts: { name: string; value: ReactNode }[] = [
    { name: t("keys.board.text"), value: maskedKey(apiKey) },
    {
      name: t("keys.board.kind"),
      value:
        apiKey.kind === "management"
          ? `${t("keys.board.managementKey")} · ${t("keys.board.managementHint")}`
          : t("keys.board.callKey"),
    },
    ...(apiKey.kind === "management"
      ? []
      : [
          {
            name: t("routingPresets.key.field"),
            value: moved ? `${presetName(apiKey)} · ${presetNote}` : presetName(apiKey),
          },
        ]),
    { name: t("keys.board.creator"), value: apiKey.created_by?.display_name ?? "—" },
    { name: t("keys.board.created"), value: format.dateTime(new Date(apiKey.created_at)) },
    {
      name: t("keys.board.lastUsed"),
      value: apiKey.last_used_at ? format.dateTime(new Date(apiKey.last_used_at)) : t("keys.board.neverUsed"),
    },
    ...(apiKey.kind === "management"
      ? []
      : [{ name: t("keys.detail.rate.name"), value: <RateFact apiKey={apiKey} /> }]),
  ];
  return (
    <div>
      {facts.map(({ name, value }) => (
        <SettingRow key={name} title={name}>
          <span>{value}</span>
        </SettingRow>
      ))}
    </div>
  );
}

// RateFact is what the key may make per minute and why: its own allowance, or the account's when it has none, or the
// account's when the key's own is looser than it (an administrator's setting), which the gateway holds the key to.
// The figure of how much of it the key used lately is not shown: the counters live with the gateway nodes, and no
// console read reaches them.
function RateFact({ apiKey }: { apiKey: Key }) {
  const { t } = useTranslation();
  const own = apiKey.rate_requests;
  const effective = apiKey.effective_rate_requests;
  if (effective === undefined) {
    return (
      <Text size="sm" tone="faint">
        {t("keys.detail.rate.unavailable")}
      </Text>
    );
  }
  const source = own === undefined ? "account" : own === effective ? "key" : "held";
  return (
    <Stack gap={4}>
      <Text>
        {effective === 0 ? t("keys.detail.rate.unlimited") : t("keys.detail.rate.perMinute", { count: effective })}
      </Text>
      <Text size="sm" tone="faint">
        {t(`keys.detail.rate.${source}`, { count: apiKey.account_rate_requests, own })}
      </Text>
      <Text size="sm" tone="faint">
        {t("keys.detail.rate.usage")}
      </Text>
    </Stack>
  );
}
