import { useSession } from "@axiom/app";
import { Dialog, Facts, TextAreaField } from "@axiom/boards/ds";
import { Stack, useFormat } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { reportText } from "./report-text";
import { say } from "./toasts";

// 报告问题 (adA_report): what a person would otherwise type out for whoever is on call, the page, the request ID of the
// call that failed, the account and the time, with what they were doing. There is no report API: the action is to copy
// it, so it is sent by whatever the team uses.
export function ReportDialog({
  page,
  requestId,
  onClose,
}: {
  page: string;
  requestId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const { email } = useSession().user;
  // The moment the report was opened is the one the facts name, not the moment it is copied.
  const [time] = useState(() => format.dateTime(new Date()));
  const [note, setNote] = useState("");
  const rows = [
    [t("shell.report.page"), page],
    ...(requestId ? [[t("shell.report.requestId"), requestId] as const] : []),
    [t("shell.report.account"), email],
    [t("shell.report.time"), time],
  ] as const;
  const copy = () => {
    const text = reportText(rows, t("shell.report.note"), note);
    // A page without the clipboard (not secure, or refused) says so and keeps the dialog, whose facts can be selected.
    (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"))).then(
      () => {
        say(t("shell.report.copied"));
        onClose();
      },
      () => say(t("shell.report.failed"), { kind: "bad" }),
    );
  };
  return (
    <Dialog
      title={t("shell.report.title")}
      description={t("shell.report.lede")}
      closeLabel={t("dialog.close", { ns: "common" })}
      onClose={onClose}
      primary={{ label: t("shell.report.copy"), onClick: copy }}
    >
      <Stack>
        <Facts rows={rows} />
        <TextAreaField
          label={t("shell.report.note")}
          name="note"
          placeholder={t("shell.report.notePlaceholder")}
          maxLength={1000}
          onInput={(event) => setNote((event.target as HTMLTextAreaElement).value)}
        />
      </Stack>
    </Dialog>
  );
}
