import type { AdminSchemas } from "@axiom/api";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { usersQuery } from "../queries";
import { useAddressParam } from "../row-drawer";

export type User = AdminSchemas["UserSummary"];
export type UserFilter = "all" | "active" | "disabled" | "deactivated";
export const userFilters = ["all", "active", "disabled", "deactivated"] as const satisfies readonly UserFilter[];

// The state filter an address's status names; anything else is no filter.
export const userFilterOf = (status: unknown): UserFilter => userFilters.find((filter) => filter === status) ?? "all";

// Whether a user may sign in: the sign-in switch is the user's, and a node of the release before does not give it, in
// which case the user is taken as allowed to.
export const signInOff = (user: User) => user.sign_in_disabled === true;

// Whether a user holds a platform role. A node that does not say (no platform_roles) is not taken as having none: the user
// stays among those that may hold one.
export const holdsRole = (user: User) => user.platform_roles === undefined || user.platform_roles.length > 0;

// The users of the site that a search by the start of the email or the name finds, which the users tab lists. The search
// (q) and the state filter (status) are the address's, so a link that names a user and leaves the filter out lists them; the filter is the server's, so a page holds only its users.
export function useUserList() {
  const navigate = useNavigate();
  const { address: q, text, setText } = useAddressParam("q");
  const filter = userFilterOf((useSearch({ strict: false }) as { status?: unknown }).status);
  const setFilter = (value: UserFilter) =>
    void navigate({
      to: ".",
      search: ((search: Record<string, unknown>) => ({
        ...search,
        status: value === "all" ? undefined : value,
        selected: undefined,
      })) as never,
      replace: true,
    });
  const query = useInfiniteQuery(usersQuery({ search: q, status: filter === "all" ? undefined : filter }));
  const rows = query.data?.pages.flatMap((page) => page.data) ?? [];
  return { q, text, setText, filter, setFilter, query, rows };
}
