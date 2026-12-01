import { Button, Cluster, Dialog, SelectField, Stack, Text, TextField } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import "./locales/lazy/observe";

// One connect dialog's fields, as the board draws them: a label key, the placeholder it shows, and whether it is a
// choice. The dialog is a preview of what connecting will ask for: every control is disabled and nothing is read.
type Field = { id: string; label: string; placeholder?: string; choice?: readonly string[] };

export const destinations: Record<string, readonly Field[]> = {
  Langfuse: [
    { id: "host", label: "host", placeholder: "https://cloud.langfuse.com" },
    { id: "pk", label: "publicKey", placeholder: "pk-lf-…" },
    { id: "sk", label: "secretKey", placeholder: "sk-lf-…" },
  ],
  Datadog: [
    { id: "site", label: "site", choice: ["US1", "US5", "EU1", "AP1"] },
    { id: "key", label: "apiKey" },
  ],
  LangSmith: [
    { id: "key", label: "apiKey", placeholder: "lsv2_…" },
    { id: "proj", label: "project", placeholder: "axiom" },
  ],
  Webhook: [{ id: "url", label: "url", placeholder: "https://example.com/hooks/axiom" }],
  "S3 / OSS": [
    { id: "bucket", label: "bucket", placeholder: "my-logs" },
    { id: "region", label: "region", placeholder: "cn-shanghai" },
    { id: "ak", label: "accessKey" },
    { id: "sk", label: "secretKey" },
  ],
  Slack: [
    { id: "url", label: "webhookUrl", placeholder: "https://hooks.slack.com/services/…" },
    { id: "what", label: "what", choice: ["whatAll", "whatOver"] },
  ],
};

// ConnectDialog shows what connecting a destination will ask for. Connecting is coming, so the fields and the button are
// disabled: no secret is accepted, kept or sent.
export function ConnectDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const fields = destinations[name] ?? [];
  const text = (key: string) => t(`observe.${key}` as never) as string;
  return (
    <Dialog title={t("observe.connect", { name })} onClose={onClose}>
      <Stack>
        <Text tone="muted">{t("observe.pendingNote")}</Text>
        {fields.map((field) =>
          field.choice ? (
            <SelectField key={field.id} label={text(field.label)} disabled defaultValue="0">
              {field.choice.map((option, index) => (
                <option key={option} value={String(index)}>
                  {option.startsWith("what") ? text(option) : option}
                </option>
              ))}
            </SelectField>
          ) : (
            <TextField key={field.id} label={text(field.label)} placeholder={field.placeholder} disabled />
          ),
        )}
        <Cluster justify="end">
          <Button type="button" size="md" onClick={onClose}>
            {t("observe.close")}
          </Button>
          <Button type="button" variant="primary" size="md" disabled>
            {`${t("observe.connectButton")} · ${t("observe.pending")}`}
          </Button>
        </Cluster>
      </Stack>
    </Dialog>
  );
}
