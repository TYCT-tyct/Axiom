import { can, useSession } from "@axiom/app";
import { useQuery } from "@tanstack/react-query";
import { ShortId } from "./parts";
import { accountQuery } from "./queries";

// AccountName is an account in a list by its name, the ID in the title. The name is read once per account and kept for
// minutes (a rename shows by then, or at once from the account's own page); where it cannot be read, a session without
// users.view or an account of another site, the cell is what ShortId makes of the ID.
export function AccountName({ id }: { id: string | undefined }) {
  const allowed = can(useSession(), "users.view");
  const account = useQuery({ ...accountQuery(id ?? ""), enabled: allowed && Boolean(id), staleTime: 5 * 60_000 });
  return account.data ? <span title={id}>{account.data.name}</span> : <ShortId id={id} />;
}
