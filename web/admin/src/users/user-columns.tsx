import { Text } from "@axiom/ui";
import type { TFunction } from "i18next";
import type { Columns } from "../list-table";
import { ShortId } from "../parts";
import type { User } from "./user-list";

// The user's account, by its number: a user's name is their account's, so the number is what tells the account apart.
export const accountColumn = (t: TFunction): Columns<User>[number] => ({
  key: "account",
  header: t("users.col.account"),
  from: "sm",
  cell: (user) => <ShortId id={user.account_id} />,
});

export const roleCell = (t: TFunction) => (user: User) =>
  user.platform_roles?.length ? (
    user.platform_roles
      .map((role) => t(`users.roles.names.${role}`, { defaultValue: role }))
      .join(t("users.roleSeparator"))
  ) : (
    <Text tone="faint">{t("users.noRole")}</Text>
  );
