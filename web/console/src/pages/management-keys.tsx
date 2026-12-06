import type { Schemas } from "@axiom/api";
import { can, LoadMore, useSession } from "@axiom/app";
import { siteQuery } from "@axiom/login";
import {
  Badge,
  Button,
  Card,
  Cluster,
  CodeBlock,
  CopyButton,
  DataState,
  EmptyState,
  Grid,
  Icon,
  Mono,
  PageFrame,
  PageHead,
  Stack,
  Table,
  Td,
  Text,
  Th,
  useFormat,
} from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SecretDialog } from "../key-dialogs";
import { CreateManagementKeyDialog, RevokeManagementKeyDialog } from "../management-key-dialogs";
import { maskedKey } from "../parts";
import { managementKeysQuery } from "../queries";
import { issueCeiling } from "./keys-data";
import { KeyDetailDialog } from "./keys-detail";
import "../locales/lazy/keys";

type Key = Schemas["Key"];
type Dialog =
  | { kind: "create" }
  | { kind: "secret"; created: Schemas["CreatedKey"] }
  | { kind: "detail"; key: Key }
  | { kind: "revoke"; key: Key };

// The management keys of the account (docs/domains/accounts.md「API key」): the keys a script uses to make and manage
// call keys. The page lists them, makes one (it must have an expiry), moves its expiry and revokes it; what a management
// key can and cannot do is fixed by the platform, so the page explains it and has no scope to choose. The design's
// "make workspaces, change budgets and guardrails" belongs to teams and stays out.
export default function ManagementKeys() {
  const { t } = useTranslation();
  const session = useSession();
  const view = can(session, "api_keys.view");
  const manage = view && can(session, "api_keys.manage");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  return (
    <PageFrame>
      <Stack>
        <PageHead
          title={t("keys.management.title")}
          lede={t("keys.management.description")}
          actions={
            manage ? (
              <Button variant="primary" size="md" onClick={() => setDialog({ kind: "create" })}>
                <Icon name="plus" />
                {t("keys.management.create")}
              </Button>
            ) : undefined
          }
        />
        {/* Without api_keys.view the list is never asked for, so it would wait forever: say why instead. */}
        {view ? (
          <Keys manage={manage} setDialog={setDialog} />
        ) : (
          <EmptyState title={t("keys.management.noPermission.title")}>
            {t("keys.management.noPermission.body")}
          </EmptyState>
        )}
        <Compare />
        <How />
      </Stack>
      <Dialogs dialog={dialog} setDialog={setDialog} />
    </PageFrame>
  );
}

function Keys({ manage, setDialog }: { manage: boolean; setDialog: (dialog: Dialog) => void }) {
  const { t } = useTranslation();
  const keys = useInfiniteQuery(managementKeysQuery);
  return (
    <DataState
      query={keys}
      isEmpty={(data) => data.pages.every((page) => page.data.length === 0)}
      empty={
        <EmptyState compact icon="key" title={t("keys.management.empty.title")}>
          {t("keys.management.empty.body")}
        </EmptyState>
      }
    >
      {(data) => (
        <>
          <KeyTable
            keys={data.pages.flatMap((page) => page.data)}
            manage={manage}
            onOpen={(key) => setDialog({ kind: "detail", key })}
            onRevoke={(key) => setDialog({ kind: "revoke", key })}
          />
          <LoadMore list={keys} />
        </>
      )}
    </DataState>
  );
}

function Dialogs({ dialog, setDialog }: { dialog: Dialog | null; setDialog: (dialog: Dialog | null) => void }) {
  const close = () => setDialog(null);
  switch (dialog?.kind) {
    case "create":
      return (
        <CreateManagementKeyDialog onClose={close} onCreated={(created) => setDialog({ kind: "secret", created })} />
      );
    case "secret":
      return <SecretDialog created={dialog.created} guide={false} onClose={close} />;
    case "detail":
      return (
        <KeyDetailDialog
          apiKey={dialog.key}
          onClose={close}
          onDelete={(key) => setDialog({ kind: "revoke", key })}
          onSaved={() => {}}
        />
      );
    case "revoke":
      return <RevokeManagementKeyDialog apiKey={dialog.key} onClose={close} />;
    default:
      return null;
  }
}

function KeyTable({
  keys,
  manage,
  onOpen,
  onRevoke,
}: {
  keys: Key[];
  manage: boolean;
  onOpen: (key: Key) => void;
  onRevoke: (key: Key) => void;
}) {
  const { t } = useTranslation();
  return (
    <Table label={t("keys.management.title")}>
      <thead>
        <tr>
          <Th>{t("keys.management.col.name")}</Th>
          <Th>{t("keys.management.col.abilities")}</Th>
          <Th>{t("keys.management.col.expires")}</Th>
          <Th align="end">{t("keys.management.col.lastUsed")}</Th>
          <Th align="end" />
        </tr>
      </thead>
      <tbody>
        {keys.map((key) => (
          <Row key={key.id} apiKey={key} manage={manage} onOpen={onOpen} onRevoke={onRevoke} />
        ))}
      </tbody>
    </Table>
  );
}

function Row({
  apiKey,
  manage,
  onOpen,
  onRevoke,
}: {
  apiKey: Key;
  manage: boolean;
  onOpen: (key: Key) => void;
  onRevoke: (key: Key) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const expired = apiKey.expires_at !== undefined && Date.parse(apiKey.expires_at) <= Date.now();
  return (
    <tr>
      <Td main>
        <Text>{apiKey.name}</Text>
        <Text size="sm" tone="faint">
          <Mono>{maskedKey(apiKey)}</Mono>
        </Text>
      </Td>
      <Td>
        <Text>{t("keys.management.abilities")}</Text>
        <Text size="sm" tone="faint">
          {issueCeiling(apiKey, format, t)}
        </Text>
      </Td>
      <Td>
        {apiKey.expires_at ? format.dateTime(new Date(apiKey.expires_at)) : null}
        {expired ? (
          <Badge tone="warn" icon="alert">
            {t("keys.expired")}
          </Badge>
        ) : null}
      </Td>
      <Td align="end">
        {apiKey.last_used_at ? format.dateTime(new Date(apiKey.last_used_at)) : t("keys.board.neverUsed")}
      </Td>
      <Td align="end">
        {manage ? (
          <Cluster justify="end">
            <Button size="sm" aria-label={t("keys.editNamed", { name: apiKey.name })} onClick={() => onOpen(apiKey)}>
              {t("keys.edit")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              aria-label={t("keys.management.revokeNamed", { name: apiKey.name })}
              onClick={() => onRevoke(apiKey)}
            >
              {t("keys.management.revoke.confirm")}
            </Button>
          </Cluster>
        ) : null}
      </Td>
    </tr>
  );
}

// What a management key can and cannot do, as the design draws it: two short lists.
function Compare() {
  const { t } = useTranslation();
  const lists = [
    { name: "can", items: ["can1", "can2", "can3"] },
    { name: "cannot", items: ["cannot1", "cannot2", "cannot3"] },
  ] as const;
  return (
    <Card title={t("keys.management.compare.title")}>
      <Grid columns={2}>
        {lists.map(({ name, items }) => (
          <Stack key={name} gap={8}>
            <Text medium>{t(`keys.management.compare.${name}`)}</Text>
            <ul>
              {items.map((item) => (
                <li key={item}>
                  <Text size="sm">{t(`keys.management.compare.${item}`)}</Text>
                </li>
              ))}
            </ul>
          </Stack>
        ))}
      </Grid>
    </Card>
  );
}

// The example that makes a key with a management key, against the site's own API domain (`getSite`'s api_base_url) and
// the management API's address (docs/domains/accounts.md「API key」); the key's text is never shown again, so the example
// holds a placeholder.
function How() {
  const { t } = useTranslation();
  const site = useQuery(siteQuery);
  const base = site.data?.api_base_url ?? "https://<API domain>";
  const text = [
    `curl ${base}/api/v1/keys \\`,
    `  -H "Authorization: Bearer <management key>" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"name": "ci-runner", "limit": 100}'`,
  ].join("\n");
  return (
    <Card title={t("keys.management.how.title")} lede={t("keys.management.how.body")}>
      <Stack gap={8}>
        <Cluster justify="end">
          <CopyButton text={text} label={t("keys.management.how.copy")} />
        </Cluster>
        <CodeBlock as="pre" size="sm">
          {text}
        </CodeBlock>
      </Stack>
    </Card>
  );
}
