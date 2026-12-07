import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors, useSession } from "@axiom/app";
import { AdminCard as Card, DataTable, Dialog } from "@axiom/boards/ds";
import { ActionButton, DataState, EmptyState, LoadMore, Select, Text, TextArea } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, type Problem } from "../change";
import en from "../locales/en/legal-documents";
import settingWords from "../locales/settings";
import zh from "../locales/zh/legal-documents";
import { ListTime } from "../parts";
import { legalDocumentQuery } from "../policy-queries";
import { accountQuery } from "../queries";
import { useCardScope } from "../setting-rows";
import { useSettingDrafts } from "../settings-drafts";
import { SettingsLayout } from "../settings-layout";
import { SiteContentPage } from "../site-content-page";

// The settings' words: the card's scope and the side column.
export const messages = {
  zh: { legalDocs: zh, ...settingWords.zh },
  en: { legalDocs: en, ...settingWords.en },
};

type Document = AdminSchemas["LegalDocument"];

const kinds = ["terms", "privacy"] as const;
const languages = ["zh", "en"] as const;
type Kind = (typeof kinds)[number];
type Language = (typeof languages)[number];
// What the publish dialog opens on: the document and language of the row it was opened from, or the first of each.
type Target = { kind?: Kind; locale?: Language };

export default function LegalDocuments() {
  const { t } = useTranslation();
  const [publishing, setPublishing] = useState<Target>();
  const site = useQuery(accountQuery(useSession().account));
  return (
    <SiteContentPage
      route="s-legal"
      title={t("shell.nav.legal")}
      scope="site"
      actions={
        site.isSuccess ? (
          <ActionButton variant="pri" icon="plus" onClick={() => setPublishing({})}>
            {t("legalDocs.publish")}
          </ActionButton>
        ) : undefined
      }
    >
      {(siteId) => (
        <Frame siteId={siteId}>
          <History siteId={siteId} publish={setPublishing} />
          {publishing ? <Publish siteId={siteId} target={publishing} onClose={() => setPublishing(undefined)} /> : null}
        </Frame>
      )}
    </SiteContentPage>
  );
}

// The page sits in the settings' frame, whose side column says what was published last; it has no rows to draft.
function Frame({ siteId, children }: { siteId: string; children: ReactNode }) {
  const drafts = useSettingDrafts<never>({ scope: `settings:legal:${siteId}`, saved: {}, writes: {} });
  return (
    <SettingsLayout drafts={drafts} page="legal" siteId={siteId}>
      {children}
    </SettingsLayout>
  );
}

function History({ siteId, publish }: { siteId: string; publish: (target: Target) => void }) {
  const { t } = useTranslation();
  const cardScope = useCardScope("site");
  const query = useInfiniteQuery(legalDocumentQuery(siteId));
  const [selected, setSelected] = useState<Document>();
  const rows = query.data?.pages.flatMap((page) => page.documents) ?? [];
  return (
    <>
      <Card layout="table" scope={cardScope}>
        <DataState query={query}>
          {() => <Current documents={rows} more={query.hasNextPage} publish={publish} />}
        </DataState>
      </Card>
      <Card title={t("legalDocs.history")} layout="table" scope={cardScope}>
        <DataState query={query} isEmpty={() => rows.length === 0} empty={<EmptyState title={t("legalDocs.empty")} />}>
          {() => <Versions documents={rows} select={setSelected} />}
        </DataState>
        <LoadMore list={query} />
      </Card>
      {selected ? (
        <Dialog
          title={t("legalDocs.document", { kind: t(`legalDocs.kinds.${selected.kind}`), version: selected.version })}
          closeLabel={t("dialog.close", { ns: "common" })}
          onClose={() => setSelected(undefined)}
          primary={{ label: t("change.close"), onClick: () => setSelected(undefined) }}
        >
          <Text breaks prose>
            {selected.body}
          </Text>
        </Dialog>
      ) : null}
    </>
  );
}

// The newest version of each document in each language (the board's table): the history is newest first, so the first
// of a pair is its current one. A pair not among the loaded versions is unpublished only once every page is loaded. A
// version's text is read in the history below.
function Current({
  documents,
  more,
  publish,
}: {
  documents: Document[];
  more: boolean;
  publish: (target: Target) => void;
}) {
  const { t } = useTranslation();
  const rows = kinds.flatMap((kind) =>
    languages.map((locale) => ({
      kind,
      locale,
      current: documents.find((doc) => doc.kind === kind && (doc.locale ?? "zh") === locale),
    })),
  );
  return (
    <DataTable
      label={t("legalDocs.current")}
      rows={rows}
      rowKey={({ kind, locale }) => `${kind}/${locale}`}
      columns={[
        { key: "kind", header: t("legalDocs.kind"), cell: ({ kind }) => t(`legalDocs.kinds.${kind}`) },
        { key: "locale", header: t("legalDocs.locale"), cell: ({ locale }) => t(`legalDocs.languages.${locale}`) },
        {
          key: "current",
          header: t("legalDocs.current"),
          cell: ({ current }) => current?.version ?? (more ? "—" : t("legalDocs.unpublished")),
        },
        {
          key: "published",
          header: t("legalDocs.publishedAt"),
          from: "sm",
          cell: ({ current }) => (current ? <ListTime at={current.published_at} /> : "—"),
        },
        {
          key: "publish",
          header: "",
          align: "end",
          cell: ({ kind, locale }) => (
            <ActionButton size="sm" onClick={() => publish({ kind, locale })}>
              {t("legalDocs.publish")}
            </ActionButton>
          ),
        },
      ]}
    />
  );
}

function Versions({ documents, select }: { documents: Document[]; select: (document: Document) => void }) {
  const { t } = useTranslation();
  return (
    <DataTable
      label={t("legalDocs.history")}
      rows={documents}
      rowKey={(doc) => `${doc.kind}/${doc.locale ?? "zh"}/${doc.version}`}
      columns={[
        { key: "kind", header: t("legalDocs.kind"), cell: (doc) => t(`legalDocs.kinds.${doc.kind}`) },
        { key: "locale", header: t("legalDocs.locale"), cell: (doc) => t(`legalDocs.languages.${doc.locale ?? "zh"}`) },
        { key: "version", header: t("legalDocs.version"), cell: (doc) => doc.version },
        {
          key: "published",
          header: t("legalDocs.publishedAt"),
          from: "sm",
          cell: (doc) => <ListTime at={doc.published_at} />,
        },
        {
          key: "read",
          header: "",
          align: "end",
          cell: (doc) => (
            <ActionButton size="sm" onClick={() => select(doc)}>
              {t("legalDocs.read")}
            </ActionButton>
          ),
        },
      ]}
    />
  );
}

function Publish({ siteId, target, onClose }: { siteId: string; target: Target; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`legal-document-publish:${siteId}`}
      title={t("legalDocs.publish")}
      action={t("legalDocs.publish")}
      intro={<p>{t("legalDocs.publishIntro")}</p>}
      warn={t("legalDocs.publishWarn")}
      fields={(error) => <PublishFields error={error} target={target} />}
      read={({ kind, locale, body }): Omit<AdminSchemas["LegalDocumentPublish"], "reason"> | Problem => {
        if ((kind !== "terms" && kind !== "privacy") || (locale !== "zh" && locale !== "en") || !body?.trim()) {
          return { problem: t("legalDocs.invalid") };
        }
        return { kind, locale, body } satisfies Omit<AdminSchemas["LegalDocumentPublish"], "reason">;
      }}
      send={(values, { key, reason }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/sites/{site_id}/legal-documents", {
            params: { path: { site_id: siteId }, header: { "Idempotency-Key": key } },
            body: { ...values, reason },
          }),
        )
      }
      done={(document) => (
        <p>{t("legalDocs.document", { kind: t(`legalDocs.kinds.${document.kind}`), version: document.version })}</p>
      )}
      onClose={onClose}
    />
  );
}

function PublishFields({ error, target }: { error: unknown; target: Target }) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <>
      <Select
        label={t("legalDocs.kind")}
        name="kind"
        defaultValue={target.kind}
        options={(["terms", "privacy"] as const).map((value) => ({ value, label: t(`legalDocs.kinds.${value}`) }))}
      />
      <Select
        label={t("legalDocs.locale")}
        name="locale"
        defaultValue={target.locale}
        options={(["zh", "en"] as const).map((value) => ({ value, label: t(`legalDocs.languages.${value}`) }))}
      />
      <TextArea
        label={t("legalDocs.body")}
        name="body"
        rows={9}
        maxLength={65_536}
        error={errors.field(error, "body")}
      />
    </>
  );
}
