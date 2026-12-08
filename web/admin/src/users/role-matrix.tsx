import { AdminCard as Card, DataTable } from "@axiom/boards/ds";
import { Text, Tick } from "@axiom/ui";
import { useTranslation } from "react-i18next";

// What each built-in platform role may do, as the baseline migration of the accounts module gives them
// (internal/accounts/migrations/00049_baseline.sql, the rows of accounts.roles): the permission names each role holds.
// No operation reads the roles, so this is the roles as they are made. The names match the contract's
// x-axiom-permission.
const roles = {
  admin: [
    "users.view",
    "users.manage",
    "credits.grant",
    "calls.search",
    "audit.view",
    "suppliers.view",
    "suppliers.manage",
    "catalog.view",
    "catalog.manage",
    "pricing.view",
    "pricing.manage",
    "operations.approve",
    "operations.manage",
    "sites.manage",
    "platform_grants.manage",
  ],
  finance: ["users.view"],
  support: ["users.view", "calls.search"],
  viewer: ["users.view", "suppliers.view", "catalog.view", "pricing.view"],
} as const;

type Role = keyof typeof roles;
const columns = Object.keys(roles) as Role[];

// The design's seven lines (用户管理, 平台角色), then the two the built-in roles hold apart from them (support searches
// calls, the viewer reads the supply): a line names several capabilities, and a role has the line when it holds every
// permission they need, so a tick never claims more than the migration gives, nor leaves out what a role may do.
export const capabilities = [
  { key: "read", needs: ["sites.manage", "calls.search", "audit.view"] },
  { key: "users", needs: ["users.view"] },
  { key: "manageUsers", needs: ["credits.grant", "users.manage"] },
  { key: "payments", needs: ["sites.manage"] },
  { key: "manageSupply", needs: ["suppliers.manage", "catalog.manage", "pricing.manage", "sites.manage"] },
  { key: "approve", needs: ["operations.approve"] },
  { key: "settings", needs: ["sites.manage", "platform_grants.manage"] },
  { key: "calls", needs: ["calls.search"] },
  { key: "supply", needs: ["suppliers.view", "catalog.view", "pricing.view"] },
] as const;

export const holds = (role: Role, needs: readonly string[]) =>
  needs.every((need) => (roles[role] as readonly string[]).includes(need));

// The bottom half of the platform roles tab, 「每个角色能做什么」.
export function RoleMatrix() {
  const { t } = useTranslation();
  return (
    <Card title={t("users.roles.matrixTitle")} layout="table">
      <DataTable<(typeof capabilities)[number]>
        label={t("users.roles.matrixTitle")}
        rows={capabilities}
        rowKey={(capability) => capability.key}
        columns={[
          // The capability wraps on a phone (the board's .admx2 td:first-child), so the roles' ticks stay in the card.
          {
            key: "capability",
            header: "",
            cell: (capability) => (
              <Text as="span" lines={2}>
                {t(`users.roles.can.${capability.key}`)}
              </Text>
            ),
          },
          ...columns.map((role) => ({
            key: role,
            header: t(`users.roles.names.${role}`),
            cell: (capability: (typeof capabilities)[number]) =>
              holds(role, capability.needs) ? <Tick label={t("users.roles.yes")} /> : null,
          })),
        ]}
      />
    </Card>
  );
}
