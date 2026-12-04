import type { AdminSchemas } from "@axiom/api";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { usersQuery } from "../queries";
import { useAddressParam } from "../row-drawer";

export type User = AdminSchemas["UserSummary"];
export type UserFilter = "all" | "active" | "disabled" | "deactivated";
export const userFilters = ["all", "active", "disabled", "deactivated"] as const satisfies readonly UserFilter[];

// Whether a user may sign in: the sign-in switch is the user's, and a node of the release before does not give it, in
// which case the user is taken as allowed to.
export const signInOff = (user: User) => user.sign_in_disabled === true;

// The users of the site that a search by the start of the email or the name finds, which the users, accounts and roles tabs all list:
// there is no operation that lists accounts or roles, so a person is found first and the account and the roles are
// reached from them. The search is the address's (q); the state filter is the server's, so a page holds only its users.
export function useUserList() {
  const { address: q, text, setText } = useAddressParam("q");
  const [filter, setFilter] = useState<UserFilter>("all");
  const query = useInfiniteQuery(usersQuery({ search: q, status: filter === "all" ? undefined : filter }));
  const rows = query.data?.pages.flatMap((page) => page.data) ?? [];
  return { q, text, setText, filter, setFilter, query, rows };
}
