import { ApiError, type Schemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import {
  Badge,
  Button,
  Cluster,
  DataState,
  EmptyState,
  Icon,
  PageFrame,
  PageHeader,
  Panel,
  Stack,
  Table,
  Td,
  Text,
  Th,
} from "@axiom/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BudgetDialog, CreateWorkspaceDialog, EditWorkspaceDialog } from "../workspace-dialogs";
import { knownColor, knownIcon } from "../workspace-look";
import { useWorkspaces } from "../workspaces";
import "../locales/lazy/keys";
import "../locales/lazy/workspaces";

type Workspace = Schemas["Workspace"];
type Dialog = { kind: "create" } | { kind: "edit"; workspace: Workspace } | { kind: "budget"; workspace: Workspace };

// Workspaces lists the account's workspaces and lets a manager make, rename, disable and budget them. It is in the menu
// once there are two; settings links here so the second can be made.
export default function Workspaces() {
  const { t } = useTranslation();
  const manage = can(useSession(), "workspaces.manage");
  const { view, query, list } = useWorkspaces();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  // A node before workspaces answers 404 to the list; that is not a missing page but a feature not there yet.
  const unavailable = query.error instanceof ApiError && query.error.status === 404;
  return (
    <PageFrame>
      <Stack>
        <PageHeader title={t("workspaces.title")} description={t("workspaces.description")} />
        {manage && view && !unavailable ? (
          <Cluster>
            <Button variant="primary" size="md" onClick={() => setDialog({ kind: "create" })}>
              <Icon name="plus" />
              {t("workspaces.create")}
            </Button>
          </Cluster>
        ) : null}
        <Panel>
          {/* Without api_keys.view the list is never asked for, so it would wait forever: say why instead. */}
          {!view ? (
            <EmptyState title={t("workspaces.noPermission.title")}>{t("workspaces.noPermission.body")}</EmptyState>
          ) : unavailable ? (
            <EmptyState title={t("workspaces.unavailable.title")}>{t("workspaces.unavailable.body")}</EmptyState>
          ) : (
            <DataState query={query}>
              {() => (
                <WorkspaceTable
                  workspaces={list}
                  manage={manage}
                  onEdit={(workspace) => setDialog({ kind: "edit", workspace })}
                  onBudget={(workspace) => setDialog({ kind: "budget", workspace })}
                />
              )}
            </DataState>
          )}
        </Panel>
      </Stack>
      {dialog?.kind === "create" ? <CreateWorkspaceDialog onClose={close} /> : null}
      {dialog?.kind === "edit" ? <EditWorkspaceDialog workspace={dialog.workspace} onClose={close} /> : null}
      {dialog?.kind === "budget" ? <BudgetDialog workspace={dialog.workspace} manage={manage} onClose={close} /> : null}
    </PageFrame>
  );
}

function WorkspaceTable({
  workspaces,
  manage,
  onEdit,
  onBudget,
}: {
  workspaces: Workspace[];
  manage: boolean;
  onEdit: (workspace: Workspace) => void;
  onBudget: (workspace: Workspace) => void;
}) {
  const { t } = useTranslation();
  return (
    <Table label={t("workspaces.title")}>
      <thead>
        <tr>
          <Th>{t("workspaces.col.name")}</Th>
          <Th>{t("workspaces.col.status")}</Th>
          <Th align="end" />
        </tr>
      </thead>
      <tbody>
        {workspaces.map((workspace) => (
          <tr key={workspace.id}>
            <Td main>
              <WorkspaceName workspace={workspace} />
              {workspace.is_default ? <Badge>{t("workspaces.default")}</Badge> : null}
              {workspace.description ? (
                <Text size="sm" tone="faint">
                  {workspace.description}
                </Text>
              ) : null}
            </Td>
            <Td>
              <Badge tone={workspace.disabled ? "warn" : "ok"} icon={workspace.disabled ? "alert" : "check"}>
                {workspace.disabled ? t("keys.disabled") : t("keys.enabled")}
              </Badge>
            </Td>
            <Td align="end">
              <Actions workspace={workspace} manage={manage} onEdit={onEdit} onBudget={onBudget} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

// The name with the icon and colour the workspace was given, for the ones the console knows; the colour is named, since
// app code sets no colours of its own.
function WorkspaceName({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const icon = knownIcon(workspace.icon);
  const color = knownColor(workspace.color);
  return (
    <Cluster gap={8}>
      {icon ? <Icon name={icon} /> : null}
      <Text>{workspace.name}</Text>
      {color ? <Badge>{t(`workspaces.look.colors.${color.name}`)}</Badge> : null}
    </Cluster>
  );
}

// A row's ways on: its keys, its budget (read by anyone who sees the list, changed by a manager), and its settings.
function Actions({
  workspace,
  manage,
  onEdit,
  onBudget,
}: {
  workspace: Workspace;
  manage: boolean;
  onEdit: (workspace: Workspace) => void;
  onBudget: (workspace: Workspace) => void;
}) {
  const { t } = useTranslation();
  return (
    <Cluster justify="end">
      <Button size="sm" asChild>
        <Link
          to="/keys"
          search={{
            name: undefined,
            prefix: undefined,
            status: undefined,
            created_after: undefined,
            created_before: undefined,
            workspace_id: workspace.id,
          }}
          aria-label={t("workspaces.keysNamed", { name: workspace.name })}
        >
          {t("workspaces.keys")}
        </Link>
      </Button>
      <Button
        size="sm"
        aria-label={t("workspaces.budgetNamed", { name: workspace.name })}
        onClick={() => onBudget(workspace)}
      >
        {t("workspaces.budget.title")}
      </Button>
      {manage ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("workspaces.editNamed", { name: workspace.name })}
          onClick={() => onEdit(workspace)}
        >
          <Icon name="pencil" />
        </Button>
      ) : null}
    </Cluster>
  );
}
