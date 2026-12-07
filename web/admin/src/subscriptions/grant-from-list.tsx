import type { AdminSchemas } from "@axiom/api";
import { LoadMore } from "@axiom/app";
import { ActionButton, DataState, Dialog, Field } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GrantSubscriptionDialog } from "../account-subscription-dialogs";
import { accountQuery } from "../queries";
import { accountsQuery } from "../users/account-list";

export function GrantFromList({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [id, setId] = useState<AdminSchemas["AccountId"]>();
  const accounts = useInfiniteQuery(accountsQuery({ search: search.trim() || undefined }));
  const account = useQuery({ ...accountQuery(id as AdminSchemas["AccountId"]), enabled: !!id });
  if (account.data && id) return <GrantSubscriptionDialog account={account.data} onClose={onClose} />;
  return (
    <Dialog title={t("subscriptions.account.grant")} onClose={onClose}>
      <Field
        label={t("subscriptions.col.account")}
        value={search}
        onChange={(event) => {
          setId(undefined);
          setSearch(event.target.value);
        }}
      />
      {id ? <DataState query={account}>{() => null}</DataState> : null}
      <DataState query={accounts}>
        {({ pages }) => (
          <>
            {pages
              .flatMap((page) => page.data ?? [])
              .map((row) => (
                <ActionButton key={row.id} onClick={() => setId(row.id)}>
                  {row.name || row.id}
                </ActionButton>
              ))}
            <LoadMore list={accounts} />
          </>
        )}
      </DataState>
    </Dialog>
  );
}
