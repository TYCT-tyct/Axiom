import { can, useSession } from "@axiom/app";
import { ActionButton, Avatar, Cluster, DrawerSection, ForbiddenState, Text } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Columns, ListTable } from "../list-table";
import { ListTime, SubLine } from "../parts";
import { PlatformGrants } from "../platform-grants";
import { usersQuery } from "../queries";
import { RowDrawer, useAddressParam, useSelected } from "../row-drawer";
import { RoleMatrix } from "./role-matrix";
import { holdsRole, type User } from "./user-list";

type Holding = "holders" | "all";
const holdings = ["holders", "all"] as const satisfies readonly Holding[];

// The design's columns (用户管理, 平台角色): the person, the roles they hold, when they were last active, and the button
// that opens their roles (not your own: an operator's own grants are refused by the server).
function roleColumns(t: TFunction, self: string, open: (user: User) => void): Columns<User> {
  return [
    {
      key: "user",
      header: t("users.col.user"),
      cell: (user) => (
        <Cluster>
          <Avatar name={user.display_name || user.email} size="sm" />
          <div>
            {user.display_name || user.email}
            {user.display_name ? <SubLine>{user.email}</SubLine> : null}
          </div>
        </Cluster>
      ),
    },
    {
      key: "roles",
      header: t("users.col.roleNames"),
      cell: (user) =>
        user.platform_roles?.length ? (
          user.platform_roles
            .map((role) => t(`users.roles.names.${role}`, { defaultValue: role }))
            .join(t("users.roleSeparator"))
        ) : (
          <Text tone="faint">{t("users.noRole")}</Text>
        ),
    },
    {
      key: "active",
      header: t("users.col.lastActive"),
      from: "lg",
      muted: true,
      cell: (user) => <ListTime at={user.last_active_at} />,
    },
    {
      key: "edit",
      header: "",
      align: "end",
      cell: (user) => (
        <ActionButton
          size="sm"
          deniedReason={user.id === self ? t("users.roles.selfGrant") : undefined}
          onClick={() => open(user)}
        >
          {t("users.roles.edit")}
        </ActionButton>
      ),
    },
  ];
}

// The platform roles tab: who may enter the admin and what they may do. No operation lists who holds a role, but a user's
// list says which they hold, so the people with a role are those among the users loaded; the box finds anyone by name or
// email (on the server), and "all" lists them too, as a person whose roles were all revoked has none to be listed by. A
// row opens the person's grants, where each can be revoked or restored; a new grant is made by the operator on the command
// line (docs/domains/accounts.md). Below the people, what each role may do.
export function RolesTab() {
  const { t } = useTranslation();
  const session = useSession();
  const { address: search, text, setText } = useAddressParam("q");
  const [selected, select] = useSelected();
  const [holding, setHolding] = useState<Holding>("holders");
  const query = useInfiniteQuery(usersQuery({ search }));
  if (!can(session, "platform_grants.manage")) {
    return <ForbiddenState />;
  }
  const loaded = query.data?.pages.flatMap((page) => page.data) ?? [];
  const rows = holding === "holders" ? loaded.filter(holdsRole) : loaded;
  const open = rows.find((user) => user.id === selected);
  return (
    <>
      <ListTable<User, Holding>
        label={t("users.tabs.roles")}
        headToolbar
        title={t("users.roles.holdersTitle")}
        lede={t("users.roles.holdersLede")}
        unit={t("users.unit")}
        search={{ label: t("users.search"), value: text, onChange: setText }}
        filter={{
          label: t("users.roles.holdingLabel"),
          value: holding,
          options: holdings.map((value) => ({ value, label: t(`users.roles.holding.${value}`) })),
          onChange: setHolding,
        }}
        query={query}
        rows={rows}
        loaded={loaded.length}
        columns={roleColumns(t, session.user.id, (user) => select(user.id))}
        rowKey={(user) => user.id}
        selected={selected}
        onOpen={(user) => select(user.id)}
        narrowed={Boolean(search) || holding !== "holders"}
        empty={{ title: t("users.roles.emptyTitle"), body: t("users.roles.emptyBody") }}
      />
      <RoleMatrix />
      {open ? (
        <RowDrawer
          title={open.email}
          subtitle={t("users.roles.drawerSubtitle")}
          keys={rows.map((user) => user.id)}
          selected={open.id}
          select={select}
        >
          <DrawerSection title={t("users.tabs.roles")}>
            <PlatformGrants owner={{ id: open.id, email: open.email }} />
          </DrawerSection>
          <Text size="sm" tone="muted">
            {t("users.roles.grantNote")}
          </Text>
        </RowDrawer>
      ) : null}
    </>
  );
}
