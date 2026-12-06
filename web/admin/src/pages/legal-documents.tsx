import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors, useSession } from "@axiom/app";
import { Dialog } from "@axiom/boards/ds";
import { ActionButton, Card, DataState, EmptyState, LoadMore, Select, Table, Td, Text, TextArea } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, type Problem } from "../change";
import en from "../locales/en/legal-documents";
import settingWords from "../locales/settings";
import zh from "../locales/zh/legal-documents";
import { Head, Time } from "../parts";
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
      <Card layout="flush" scope={cardScope}>
        <DataState query={query}>
          {() => <Current documents={rows} more={query.hasNextPage} publish={publish} />}
        </DataState>
      </Card>
      <Card title={t("legalDocs.history")} layout="flush" scope={cardScope}>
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
  return (
    <Table label={t("legalDocs.current")}>
      <Head
        cols={[
          [t("legalDocs.kind"), { main: true }],
          t("legalDocs.locale"),
          t("legalDocs.current"),
          [t("legalDocs.publishedAt"), { from: "sm" }],
        ]}
        action
      />
      <tbody>
        {kinds.flatMap((kind) =>
          languages.map((locale) => {
            const current = documents.find(
              (document) => document.kind === kind && (document.locale ?? "zh") === locale,
            );
            return (
              <tr key={`${kind}/${locale}`}>
                <Td main>{t(`legalDocs.kinds.${kind}`)}</Td>
                <Td>{t(`legalDocs.languages.${locale}`)}</Td>
                <Td>{current?.version ?? (more ? "—" : t("legalDocs.unpublished"))}</Td>
                <Td from="sm">{current ? <Time at={current.published_at} /> : "—"}</Td>
                <Td actions>
                  <ActionButton size="sm" onClick={() => publish({ kind, locale })}>
                    {t("legalDocs.publish")}
                  </ActionButton>
                </Td>
              </tr>
            );
          }),
        )}
      </tbody>
    </Table>
  );
}

function Versions({ documents, select }: { documents: Document[]; select: (document: Document) => void }) {
  const { t } = useTranslation();
  return (
    <Table label={t("legalDocs.history")}>
      <Head
        cols={[
          [t("legalDocs.kind"), { main: true }],
          t("legalDocs.locale"),
          t("legalDocs.version"),
          [t("legalDocs.publishedAt"), { from: "sm" }],
        ]}
        action
      />
      <tbody>
        {documents.map((document) => (
          <tr key={`${document.kind}/${document.locale ?? "zh"}/${document.version}`}>
            <Td main>{t(`legalDocs.kinds.${document.kind}`)}</Td>
            <Td>{t(`legalDocs.languages.${document.locale ?? "zh"}`)}</Td>
            <Td>{document.version}</Td>
            <Td from="sm">
              <Time at={document.published_at} />
            </Td>
            <Td actions>
              <ActionButton size="sm" onClick={() => select(document)}>
                {t("legalDocs.read")}
              </ActionButton>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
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
