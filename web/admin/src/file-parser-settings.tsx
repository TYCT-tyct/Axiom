import { type AdminSchemas, ApiError, adminApi, unwrapChange } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { ActionButton, DataState, Text } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog } from "./change";
import { Facts } from "./parts";
import { fileParserSettingsQuery } from "./queries";
import { PageScope, SecretSetting, SettingsCard, TextSetting } from "./setting-rows";
import { SettingsSubmit, useSettingDrafts } from "./settings-drafts";

type View = AdminSchemas["FileParserSettings"];
type Key = "parser.url" | "parser.key";

// The plugins page's 文件解析 tab: the service files go to as a card of two rows edited in place (adPg_plugins in the
// board), submitted with the other settings' bar, and its connection test in the page's head.
export function FileParserSettings() {
  const { t } = useTranslation();
  const query = useQuery(fileParserSettingsQuery);
  // A node of an older release has no such settings: the rest of the admin still works, so a card stands in.
  if (query.error instanceof ApiError && query.error.status === 404) {
    return (
      <Facts
        title={t("settings.fileParser.title")}
        rows={[[t("settings.fileParser.unavailableLabel"), t("settings.fileParser.unavailable")]]}
      />
    );
  }
  return <DataState query={query}>{(view) => <Rows view={view} />}</DataState>;
}

function Rows({ view }: { view: View }) {
  const { t } = useTranslation();
  const disabled = !can(useSession(), "sites.manage");
  const url = (values: Record<Key, unknown>) => String(values["parser.url"]).trim();
  const drafts = useSettingDrafts<Key>({
    scope: "settings:file-parser",
    saved: { "parser.url": view.url ?? "", "parser.key": "" },
    // A key with no service to go to; both empty turns parsing off.
    verify: (values) =>
      String(values["parser.key"]).trim() !== "" && url(values) === ""
        ? t("settings.fileParser.keyWithoutURL")
        : undefined,
    writes: {
      setFileParserSettings: (values, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/settings/file-parser", {
            params: { header: { "Idempotency-Key": key } },
            body: {
              settings: { url: url(values) || undefined, key: String(values["parser.key"]).trim() || undefined },
              reason,
            },
          }),
        ),
    },
  });
  return (
    <PageScope.Provider value="platform">
      <SettingsCard scope="platform" title={t("settings.fileParser.card")}>
        <TextSetting drafts={drafts} setting="parser.url" width={280} mono disabled={disabled} />
        <SecretSetting drafts={drafts} setting="parser.key" isSet={view.has_key === true} disabled={disabled} />
        {view.source === "environment" || view.restart_required ? (
          <Text size="sm" tone="faint">
            {[
              view.source === "environment" ? t("settings.fileParser.sources.environment") : undefined,
              view.restart_required ? t("settings.fileParser.restartBody") : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        ) : null}
      </SettingsCard>
      <SettingsSubmit drafts={drafts} />
    </PageScope.Provider>
  );
}

// TestParserButton is the page's 测试连接: the saved configuration's health check, never what is typed and not yet
// submitted.
export function TestParserButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const query = useQuery(fileParserSettingsQuery);
  if (query.isError || !can(useSession(), "sites.manage")) return null;
  return (
    <>
      <ActionButton icon="status" onClick={() => setOpen(true)}>
        {t("settings.fileParser.test")}
      </ActionButton>
      {open ? <TestDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function TestDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation="file-parser-settings-test"
      title={t("settings.fileParser.testTitle")}
      intro={<p>{t("settings.fileParser.testIntro")}</p>}
      action={t("settings.fileParser.send")}
      verdict
      fields={() => null}
      read={() => ({})}
      send={(_, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/settings/file-parser/tests", {
            params: { header: { "Idempotency-Key": key } },
            body: { reason },
          }),
        )
      }
      done={(result) => <p>{t(`settings.fileParser.status.${result.status ?? "failed"}`)}</p>}
      onClose={onClose}
    />
  );
}
