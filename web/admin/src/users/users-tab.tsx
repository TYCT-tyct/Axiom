import { can, useSession } from "@axiom/app";
import {
  ActionButton,
  Avatar,
  Cluster,
  DrawerFacts,
  DrawerSection,
  Reminder,
  StatusDot,
  Text,
  TextLink,
  useFormat,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SignInAction } from "../account-actions";
import { GrantButton } from "../credit-dialog";
import type { Columns, Format } from "../list-table";
import { shortId } from "../orders/states";
import { SubLine } from "../parts";
import { PlatformGrants } from "../platform-grants";
import { accountQuery } from "../queries";
import { RowDrawer } from "../row-drawer";
import { BulkSignIn } from "./bulk-sign-in";
import { accountColumn } from "./user-columns";
import { signInOff, type User } from "./user-list";
import { UserTable } from "./user-table";

// An amount of the user's own account; a node of the release before does not give it.
const amount = (money: User["balance"], format: Format) => (money ? format.rounded(money) : "—");

// The design's columns (用户管理, 用户): the person with their name and a tag when they cannot sign in, their account, its
// balance and this month's spending, when they were last active, and their platform roles.
export function userColumns(t: TFunction, format: Format): Columns<User> {
  return [
    {
      key: "user",
      header: t("users.col.user"),
      cell: (user) => (
        <Cluster>
          <Avatar name={user.display_name || user.email} size="sm" />
          <div>
            <Cluster>
              {user.display_name || user.email}
              {signInOff(user) ? <Reminder kind="disabled" /> : null}
            </Cluster>
            {user.display_name ? <SubLine>{user.email}</SubLine> : null}
          </div>
        </Cluster>
      ),
    },
    accountColumn(t),
    {
      key: "balance",
      header: t("users.col.balance"),
      align: "end",
      cell: (user) => amount(user.balance, format),
      sort: (user) => (user.balance ? Number(user.balance.amount) : undefined),
    },
    {
      key: "spent",
      header: t("users.col.spent"),
      align: "end",
      from: "lg",
      cell: (user) => amount(user.spent_this_month, format),
      sort: (user) => (user.spent_this_month ? Number(user.spent_this_month.amount) : undefined),
    },
    {
      key: "active",
      header: t("users.col.lastActive"),
      from: "lg",
      muted: true,
      cell: (user) => (user.last_active_at ? format.dateTimeMinute(new Date(user.last_active_at)) : "—"),
    },
    {
      key: "roles",
      header: t("users.col.roles"),
      from: "lg",
      cell: (user) =>
        user.platform_roles?.length ? (
          user.platform_roles
            .map((role) => t(`users.roles.names.${role}`, { defaultValue: role }))
            .join(t("users.roleSeparator"))
        ) : (
          <Text tone="faint">{t("users.noRole")}</Text>
        ),
    },
  ];
}

// The users tab: who has signed up, found by the start of their name or email, and a drawer for one of them: which account is
// theirs, whether they may sign in, the platform roles they hold, and the two things a support person does for them,
// stop their sign-in and give credit.
export function UsersTab() {
  const { t } = useTranslation();
  const format = useFormat();
  const manage = can(useSession(), "users.manage");
  return (
    <UserTable
      label={t("users.tabs.users")}
      unit={t("users.unit")}
      keyOf={(user) => user.id}
      columns={userColumns(t, format)}
      bulk={manage ? (picked, selection) => <BulkSignIn picked={picked} selection={selection} /> : undefined}
    >
      {({ open, keys, select }) =>
        open ? (
          <RowDrawer
            title={open.email}
            subtitle={t("users.drawer.subtitle", { tier: open.tier.name })}
            keys={keys}
            selected={open.id}
            select={select}
            footer={<UserActions user={open} />}
          >
            <UserBody user={open} />
          </RowDrawer>
        ) : null
      }
    </UserTable>
  );
}

// Deactivated, or active or stopped.
function UserStatus({ user }: { user: User }) {
  const { t } = useTranslation();
  const format = useFormat();
  if (user.deactivated_at) {
    return (
      <StatusDot tone="neutral">
        {t("users.deactivated", { date: format.dateTime(new Date(user.deactivated_at)) })}
      </StatusDot>
    );
  }
  return (
    <StatusDot tone={user.status === "active" ? "ok" : "neutral"}>
      {t(user.status === "active" ? "users.active" : "users.disabled")}
    </StatusDot>
  );
}

// Whether the user may sign in; a node that does not say leaves it unknown.
function SignInStatus({ user }: { user: User }) {
  const { t } = useTranslation();
  if (user.sign_in_disabled === undefined) {
    return <>{t("users.account.unavailable")}</>;
  }
  return (
    <StatusDot tone={user.sign_in_disabled ? "neutral" : "ok"}>
      {t(user.sign_in_disabled ? "users.account.signInDisabled" : "users.account.signInActive")}
    </StatusDot>
  );
}

function UserBody({ user }: { user: User }) {
  const { t } = useTranslation();
  const format = useFormat();
  const session = useSession();
  return (
    <>
      <DrawerFacts
        rows={[
          [
            t("users.col.account"),
            <TextLink key="account">
              <Link to="/users/accounts" search={{ selected: user.account_id }}>
                {t("users.drawer.openAccount")} {shortId(user.account_id)}
              </Link>
            </TextLink>,
          ],
          [t("users.col.status"), <UserStatus key="status" user={user} />],
          [t("users.account.signIn"), <SignInStatus key="sign-in" user={user} />],
          [t("users.col.tier"), user.tier.name],
          [
            t("users.col.mfa"),
            <StatusDot key="mfa" tone={user.mfa_enabled ? "ok" : "neutral"}>
              {user.mfa_enabled ? t("users.mfaOn") : t("users.mfaOff")}
            </StatusDot>,
          ],
          [t("users.col.created"), format.dateTime(new Date(user.created_at))],
        ]}
      />
      {user.deactivated_at ? <p>{t("users.deactivatedNote")}</p> : null}
      {can(session, "platform_grants.manage") ? (
        <DrawerSection title={t("users.tabs.roles")}>
          <PlatformGrants owner={{ id: user.id, email: user.email }} />
        </DrawerSection>
      ) : null}
      {can(session, "calls.search") ? (
        <DrawerSection title={t("users.drawer.calls")}>
          <TextLink>
            <Link to="/calls" search={{ account_id: user.account_id }}>
              {t("users.drawer.openCalls")}
            </Link>
          </TextLink>
        </DrawerSection>
      ) : null}
    </>
  );
}

// What a person with users.manage does to the user (stop or allow their sign-in) and with credits.grant to the account
// (give credit, which needs the account read: its balance and currency).
export function UserActions({ user }: { user: User }) {
  const { t } = useTranslation();
  const session = useSession();
  const manage = can(session, "users.manage");
  const [signIn, setSignIn] = useState(false);
  const account = useQuery(accountQuery(user.account_id));
  return (
    <>
      {manage && user.sign_in_disabled !== undefined && !user.deactivated_at ? (
        <ActionButton
          variant="gho"
          deniedReason={user.id === session.user.id ? t("users.drawer.selfSignIn") : undefined}
          onClick={() => setSignIn(true)}
        >
          {t(user.sign_in_disabled ? "users.account.enableSignIn" : "users.account.disableSignIn")}
        </ActionButton>
      ) : null}
      {account.data ? <GrantButton account={account.data} /> : null}
      {signIn && user.sign_in_disabled !== undefined ? (
        <SignInAction
          owner={{ id: user.id, email: user.email }}
          accountId={user.account_id}
          disabled={user.sign_in_disabled}
          onClose={() => setSignIn(false)}
        />
      ) : null}
    </>
  );
}
