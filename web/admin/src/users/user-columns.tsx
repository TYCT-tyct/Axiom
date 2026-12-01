import { Avatar, Cluster } from "@axiom/ui";
import type { TFunction } from "i18next";
import type { Columns, Format } from "../list-table";
import { ShortId, State } from "../parts";
import { signInOff, type User } from "./user-list";

// The columns the users, accounts and roles tabs have in common, each with the words its tab gives the header.
type Column = Columns<User>[number];

// The person: a name to see them by.
export const personColumn = (header: string): Column => ({
  key: "user",
  header,
  cell: (user) => (
    <Cluster>
      <Avatar name={user.email} size="sm" />
      {user.email}
    </Cluster>
  ),
});

export const accountColumn = (t: TFunction): Column => ({
  key: "account",
  header: t("users.col.account"),
  from: "sm",
  cell: (user) => <ShortId id={user.account_id} />,
});

export const tierColumn = (t: TFunction): Column => ({
  key: "tier",
  header: t("users.col.tier"),
  from: "lg",
  cell: (user) => user.tier.name,
});

export const createdColumn = (t: TFunction, format: Format): Column => ({
  key: "created",
  header: t("users.col.created"),
  from: "lg",
  muted: true,
  cell: (user) => format.dateTime(new Date(user.created_at)),
  sort: (user) => Date.parse(user.created_at),
});

// Whether the user is in good standing: active, and allowed to sign in.
export const standingColumn = (t: TFunction): Column => ({
  key: "status",
  header: t("users.col.status"),
  cell: (user) => {
    const good = user.status === "active" && !signInOff(user);
    return <State tone={good ? "good" : "warn"}>{t(good ? "users.active" : "users.signInOff")}</State>;
  },
});

// Where the user stands, for the users list: active, disabled by an administrator, or deactivated by the user, with when.
export const userStatusColumn = (t: TFunction, format: Format): Column => ({
  key: "state",
  header: t("users.col.status"),
  from: "sm",
  cell: (user) =>
    user.deactivated_at ? (
      <State tone="warn">{t("users.deactivated", { date: format.dateTime(new Date(user.deactivated_at)) })}</State>
    ) : (
      <State tone={user.status === "active" ? "good" : "warn"}>
        {t(user.status === "active" ? "users.active" : "users.disabled")}
      </State>
    ),
});
