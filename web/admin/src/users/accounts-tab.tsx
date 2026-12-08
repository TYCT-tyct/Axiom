import type { AdminSchemas } from "@axiom/api";
import { MoneyText, Tag, useFormat } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { type Columns, type Format, ListTable } from "../list-table";
import { Named } from "../parts";
import { useAddressParam, useSelected } from "../row-drawer";
import { AccountDrawer } from "./account-drawer";
import { accountsQuery } from "./account-list";

type Account = AdminSchemas["AccountSummary"];
type Kind = "all" | Account["kind"];
const kinds = ["all", "organization", "personal"] as const satisfies readonly Kind[];

// The design's columns (用户管理, 账户): the account with a tag when its calls are paused, its tier, balance and this
// month's spending, and how many keys and members it has. A tablet keeps the account, balance and spending, a phone the
// account and balance (the board's adtx and phx).
function accountColumns(t: TFunction, format: Format): Columns<Account> {
  return [
    {
      key: "account",
      header: t("users.col.account"),
      cell: (account) => (
        <Named
          name={account.name}
          tags={account.calls_suspended ? <Tag>{t("users.account.pausedTag")}</Tag> : null}
          sub={t(`users.account.kind.${account.kind}`)}
        />
      ),
    },
    { key: "tier", header: t("users.col.tier"), from: "lg", cell: (account) => account.tier.name },
    {
      key: "balance",
      header: t("users.col.balanceShort"),
      align: "end",
      cell: (account) => <MoneyText money={account.balance} />,
      sort: (account) => Number(account.balance.amount),
    },
    {
      key: "spent",
      header: t("users.col.spent"),
      align: "end",
      from: "sm",
      cell: (account) => <MoneyText money={account.spent_this_month} />,
      sort: (account) => Number(account.spent_this_month.amount),
    },
    {
      key: "keys",
      header: t("users.col.keys"),
      align: "end",
      from: "lg",
      cell: (account) => format.number(account.key_count),
      sort: (account) => account.key_count,
    },
    {
      key: "members",
      header: t("users.col.members"),
      align: "end",
      from: "lg",
      cell: (account) => format.number(account.member_count),
      sort: (account) => account.member_count,
    },
  ];
}

// The accounts tab: the site's accounts, found by the start of the account's name or its owner's email and kept to the
// team or personal ones by the server, and a row opens the account's drawer. A link to an account that is not among
// those listed (one from an order, or a bookmark) opens its drawer all the same.
export function AccountsTab() {
  const { t } = useTranslation();
  const format = useFormat();
  const navigate = useNavigate();
  const { address: search, text, setText } = useAddressParam("q");
  const kindParam = (useSearch({ strict: false }) as { kind?: unknown }).kind;
  const kind = kinds.find((one) => one === kindParam) ?? "all";
  const [selected, select] = useSelected();
  const query = useInfiniteQuery(accountsQuery({ search, kind: kind === "all" ? undefined : kind }));
  const rows = query.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <>
      <ListTable<Account, Kind>
        label={t("users.tabs.accounts")}
        unit={t("users.unitAccount")}
        search={{ label: t("users.accountSearch"), value: text, onChange: setText }}
        filter={{
          label: t("users.kindLabel"),
          value: kind,
          options: kinds.map((value) => ({ value, label: t(`users.kind.${value}`) })),
          onChange: (value) =>
            void navigate({
              to: ".",
              search: ((current: Record<string, unknown>) => ({
                ...current,
                kind: value === "all" ? undefined : value,
                selected: undefined,
              })) as never,
              replace: true,
            }),
        }}
        query={query}
        rows={rows}
        loaded={rows.length}
        columns={accountColumns(t, format)}
        rowKey={(account) => account.id}
        dim={(account) => account.calls_suspended}
        selected={selected}
        onOpen={(account) => select(account.id)}
        narrowed={Boolean(search) || kind !== "all"}
        empty={{ title: t("users.accountsEmpty.title"), body: t("users.accountsEmpty.body") }}
      />
      {selected ? <AccountDrawer id={selected} keys={rows.map((account) => account.id)} select={select} /> : null}
    </>
  );
}
