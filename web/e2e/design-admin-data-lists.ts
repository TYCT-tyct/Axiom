import type { AdminState } from "./admin-data.ts";
import { type BoardData, boardUsers } from "./design-admin-data.ts";
import { userId } from "./mock-auth.ts";

// The board's demo data for the admin's list pages (design/admin-lists-rulings.ts), one adapter per API shape, as
// design-admin-data.ts does for the users and accounts.

// boardRoles is boardUsers with the board's own person (AD.me, 林知远) as the session's user, so their row's 修改 is the
// greyed one, as on the board.
export function boardRoles(state: AdminState, ad: BoardData) {
  boardUsers(state, ad);
  const me = state.users.find((user) => user.email === (ad.me as { e: string }).e);
  if (me) me.id = userId(state.account);
}
