import { consoleApi, type Schemas, unwrap } from "@axiom/api";
import { arrivedWhole } from "@axiom/fx";
import { legalBlocks, legalDocumentsForLanguage } from "@axiom/login";
import { Button, DataState, DocumentText, EmptyState, Tag } from "@axiom/ui";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SiteShell } from "./models-frame";
import styles from "./reserved.module.css";

export type ReservedKind = "docs" | "terms" | "privacy";

// The pages the site holds a place for (#816): /docs has nothing to show yet; /terms and /privacy show the document the
// site has published (the same public call the sign-in pages read) and the reserved state until it has.
export function Reserved({ kind }: { kind: ReservedKind }) {
  useEffect(() => arrivedWhole(), []);
  return (
    <SiteShell page={kind === "docs" ? "docs" : "other"}>
      <div className={styles.page}>{kind === "docs" ? <Soon kind={kind} /> : <Legal kind={kind} />}</div>
    </SiteShell>
  );
}

function Soon({ kind }: { kind: ReservedKind }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={t(`reserved.${kind}.title`)}
      action={
        <Button asChild>
          <a href="/">{t("reserved.home")}</a>
        </Button>
      }
    >
      <Tag>{t("reserved.soon")}</Tag> {t(`reserved.${kind}.body`)}
    </EmptyState>
  );
}

type Documents = Schemas["LegalDocuments"];
type Query = {
  status: "pending" | "error" | "success";
  data: Documents | undefined;
  error: unknown;
  errorUpdatedAt: number;
};

function Legal({ kind }: { kind: "terms" | "privacy" }) {
  const { t, i18n } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState<Query>({ status: "pending", data: undefined, error: null, errorUpdatedAt: 0 });
  useEffect(() => {
    const call = new AbortController();
    setQuery((previous) => ({ ...previous, status: "pending", error: null }));
    unwrap(consoleApi.GET("/api/console/v1/legal", { params: { query: { locales: "all" } }, signal: call.signal }))
      .then((data) => call.signal.aborted || setQuery({ status: "success", data, error: null, errorUpdatedAt: 0 }))
      .catch(
        (error: unknown) =>
          call.signal.aborted || setQuery({ status: "error", data: undefined, error, errorUpdatedAt: Date.now() }),
      );
    return () => call.abort();
  }, [attempt]);
  const published = (data: Documents) =>
    legalDocumentsForLanguage(data.documents, i18n.resolvedLanguage ?? i18n.language).find(
      (document) => document.kind === kind,
    );
  return (
    <DataState
      query={{ ...query, refetch: () => setAttempt((n) => n + 1) }}
      isEmpty={(data) => !published(data)}
      empty={<Soon kind={kind} />}
    >
      {(data) => {
        const document = published(data);
        return document ? (
          <DocumentText
            title={t(`reserved.${kind}.title`)}
            lede={t("reserved.version", { version: document.version })}
            blocks={legalBlocks(document.body)}
          />
        ) : null;
      }}
    </DataState>
  );
}
