import { useSession } from "@axiom/app";
import { ActionButton, CopyButton, StateActionsProvider } from "@axiom/ui";
import { type RegisteredRouter, useChildMatches } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pageLabelKey } from "./nav";
import { ReportDialog } from "./report-dialog";

const ReportContext = createContext<(requestId: string | null) => void>(() => {});

// useReportProblem opens 报告问题; the help menu has no failed call to name, so it passes no request ID.
export const useReportProblem = () => useContext(ReportContext);

// StateActionsHost gives every page the two things the design adds to the shared states: 复制申请说明 under 没有权限
// (askperm), which the route's guard and a page's own 403 both show, and 报告问题 under a failed load (adA_report),
// with the request ID of the call that failed. It also holds the report dialog, so the help menu opens the same one.
export function StateActionsHost({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { email } = useSession().user;
  const path = useChildMatches<RegisteredRouter, string>({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  const [report, setReport] = useState<{ requestId: string | null }>();
  const labelKey = pageLabelKey(path);
  const page = labelKey ? t(labelKey) : path;
  const actions = useMemo(
    () => ({
      forbidden: (
        <CopyButton
          text={t("shell.askPermissionText", { page, email, interpolation: { escapeValue: false } })}
          label={t("shell.askPermission")}
        />
      ),
      failed: (requestId: string | null) => (
        <ActionButton size="sm" icon="alert" onClick={() => setReport({ requestId })}>
          {t("shell.reportProblem")}
        </ActionButton>
      ),
    }),
    [t, page, email],
  );
  return (
    <ReportContext.Provider value={(requestId) => setReport({ requestId })}>
      <StateActionsProvider value={actions}>{children}</StateActionsProvider>
      {report ? <ReportDialog page={page} requestId={report.requestId} onClose={() => setReport(undefined)} /> : null}
    </ReportContext.Provider>
  );
}
