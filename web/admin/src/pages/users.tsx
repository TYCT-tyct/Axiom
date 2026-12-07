import { can, useSession } from "@axiom/app";
import { PageBody } from "@axiom/boards/ds";
import { useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import enGrants from "../locales/en/platform-grants";
import enUsers from "../locales/en/users";
import settingsMessages from "../locales/settings";
import subscriptionMessages from "../locales/subscriptions";
import zhGrants from "../locales/zh/platform-grants";
import zhUsers from "../locales/zh/users";
import { RouteTabs } from "../row-drawer";
import { AccountsTab } from "../users/accounts-tab";
import { RolesTab } from "../users/roles-tab";
import { NewTierButton, TiersTab } from "../users/tiers-tab";
import { UsersTab } from "../users/users-tab";

const tabs = {
  "/users": UsersTab,
  "/users/accounts": AccountsTab,
  "/users/roles": RolesTab,
  "/users/tiers": TiersTab,
} as const;
type Tab = keyof typeof tabs;

// 用户管理: the people who signed up, the accounts they own, the platform roles that let some of them into the admin, and
// the tiers accounts are in, as tabs of one page. Users and accounts are apart: an account is the money and the limits,
// a user is a person who signs in. The old /accounts/{id} address leads to the account's drawer (routes/people.ts).
export default function Users() {
  const { t } = useTranslation();
  const path = useLocation({ select: (location) => location.pathname.replace(/\/$/, "") || "/" }) as Tab;
  const roles = can(useSession(), "platform_grants.manage");
  const Current = tabs[path] ?? UsersTab;
  return (
    <PageBody
      route="users"
      title={t("shell.nav.users")}
      lede={path === "/users/tiers" ? t("users.tiers.lede") : undefined}
      actions={path === "/users/tiers" ? <NewTierButton /> : undefined}
      tabs={
        <RouteTabs
          label={t("users.tabs.label")}
          current={path}
          tabs={[
            { key: "/users", to: "/users", label: t("users.tabs.users") },
            { key: "/users/accounts", to: "/users/accounts", label: t("users.tabs.accounts") },
            ...(roles ? [{ key: "/users/roles" as const, to: "/users/roles", label: t("users.tabs.roles") }] : []),
            { key: "/users/tiers", to: "/users/tiers", label: t("users.tabs.tiers") },
          ]}
        />
      }
    >
      <Current />
    </PageBody>
  );
}

export const messages = {
  en: { ...settingsMessages.en, ...subscriptionMessages.en, platformGrants: enGrants, users: enUsers },
  zh: { ...settingsMessages.zh, ...subscriptionMessages.zh, platformGrants: zhGrants, users: zhUsers },
};
