import { type AdminSchemas, ApiError } from "@axiom/api";
import { LoadMore } from "@axiom/app";
import { DrawerFacts, DrawerSection } from "@axiom/boards/ds";
import { DataState, Text, useFormat } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { accountFailoverQuery, accountKeysQuery } from "./account-queries";
import { State } from "./parts";

type Account = AdminSchemas["AccountDetail"];

// Whether the node has the read: a node of the release before answers 404 for the operation, and the section is left out
// rather than shown as an error.
const missing = (error: unknown) => error instanceof ApiError && error.status === 404;

// An account's keys in its drawer (read-only): the name, which kind, the last four characters, whether it is disabled or
// past its expiry, and when it was last used. The key text is never kept, so there is nothing more to show.
export function AccountKeys({ account }: { account: Account }) {
  const { t } = useTranslation();
  const format = useFormat();
  const query = useInfiniteQuery(accountKeysQuery(account.id));
  if (missing(query.error)) return null;
  const now = Date.now();
  return (
    <DrawerSection title={t("users.account.keys.title")}>
      <DataState
        query={query}
        isEmpty={(data) => data.pages[0]?.data.length === 0}
        empty={<Text tone="muted">{t("users.account.keys.empty")}</Text>}
      >
        {(data) => (
          <DrawerFacts
            rows={data.pages
              .flatMap((page) => page.data)
              .map((key) => {
                const expired = key.expires_at !== undefined && Date.parse(key.expires_at) <= now;
                const expiry = key.expires_at
                  ? t("users.account.keys.expiresOn", { date: format.dateTime(new Date(key.expires_at)) })
                  : t("users.account.keys.noExpiry");
                const used = key.last_used_at
                  ? t("users.account.keys.usedOn", { date: format.dateTime(new Date(key.last_used_at)) })
                  : t("users.account.keys.neverUsed");
                return [
                  key.name,
                  <span key={key.id}>
                    {t("users.account.keys.line", {
                      prefix: key.prefix,
                      last4: key.last4,
                      kind: t(`users.account.keys.kind.${key.kind}`),
                    })}{" "}
                    {key.disabled ? <State tone="warn">{t("users.account.keys.disabled")}</State> : null}{" "}
                    {expired ? <State tone="warn">{t("users.account.keys.expired")}</State> : null}
                    <br />
                    {t("users.account.keys.meta", { expiry, used })}
                  </span>,
                ] as const;
              })}
          />
        )}
      </DataState>
      <LoadMore list={query} />
    </DrawerSection>
  );
}

// What the account chose for a failed attempt (read-only): whether another line is tried, and how long an attempt waits.
export function AccountFailover({ account }: { account: Account }) {
  const { t } = useTranslation();
  const query = useQuery(accountFailoverQuery(account.id));
  if (missing(query.error)) return null;
  return (
    <DrawerSection title={t("users.account.failover.title")}>
      <DataState query={query}>
        {(failover) => (
          <DrawerFacts
            rows={[
              [
                t("users.account.failover.fallbacks"),
                <State key="fallbacks" tone={failover.fallbacks ? "good" : "warn"}>
                  {t(failover.fallbacks ? "users.account.failover.on" : "users.account.failover.off")}
                </State>,
              ],
              [
                t("users.account.failover.timeout"),
                failover.timeout_seconds === undefined
                  ? t("users.account.failover.gatewayLimit")
                  : t("users.account.failover.seconds", { count: failover.timeout_seconds }),
              ],
            ]}
          />
        )}
      </DataState>
    </DrawerSection>
  );
}
