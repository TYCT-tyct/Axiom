import { Loading, MetricStrip, type StripItem, Text, useFormat } from "@axiom/ui";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { SupplierView } from "../queries";
import { NativeBalance, useTrafficRead } from "./parts";
import { connected } from "./setup";
import { modeOf, type Traffic } from "./upstream";

type T = TFunction<"admin">;

// A balance that lasts fewer days than this is the one to warn of, as on the list.
const shortDays = 5;

// The account's figures (adSupNumsOne), shown once it is connected. A relay: its balance, the last day's success and
// share of all requests, and its groups taken in of those it lists. A custom API or a cloud account, which has no
// balance: time to first token, success, share, and its line (a cloud's regions). The design's 本月花费 has no figure
// in the API and is not drawn. The traffic figures need the monitor's permission and are left out without it; while
// the monitor answers the strip waits, and an account without calls says so rather than 0%.
export function SupplierFigures({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const format = useFormat();
  const { traffic, pending } = useTrafficRead();
  if (!connected(detail)) return null;
  const own = traffic?.ofSupplier(detail.supplier.id);
  const relay = modeOf(detail.supplier) === "relay";
  const flows = own ? trafficItems(t, format, own, relay) : [];
  const items = relay ? [balanceItem(t, detail), ...flows, groupsItem(t, detail)] : [...flows, lineItem(t, detail)];
  return <Loading pending={pending}>{() => <MetricStrip label={t("upstream.detail.strip")} items={items} />}</Loading>;
}

// The last day's traffic of the account: time to first token (not for a relay, whose groups each have their own), the
// share of calls that did not fail, and its share of all requests. Without calls, the rate and the first token are
// not known and say so.
function trafficItems(t: T, format: ReturnType<typeof useFormat>, own: Traffic, relay: boolean): StripItem[] {
  const quiet = own.calls === 0 ? t("upstream.detail.noTraffic") : undefined;
  const ms = own.firstTokenMs;
  const first: StripItem = {
    key: "first",
    label: t("upstream.detail.firstToken"),
    value: ms === undefined ? "—" : format.decimal(String(ms / 1000)),
    suffix: ms === undefined ? undefined : t("upstream.detail.seconds"),
    note: ms === undefined ? quiet : t("upstream.detail.firstTokenNote"),
  };
  return [
    ...(relay ? [] : [first]),
    {
      key: "rate",
      label: t("upstream.detail.rate"),
      value: own.rate === undefined ? "—" : (own.rate * 100).toFixed(2),
      suffix: own.rate === undefined ? undefined : "%",
      note: quiet,
    },
    {
      key: "share",
      label: t("upstream.detail.share"),
      value: own.share === undefined ? "—" : (own.share * 100).toFixed(0),
      suffix: own.share === undefined ? undefined : "%",
      note: t("upstream.detail.shareOf"),
    },
  ];
}

function balanceItem(t: T, { supplier }: SupplierView): StripItem {
  const days = supplier.balance_days;
  return {
    key: "balance",
    label: t("upstream.detail.balance"),
    value: supplier.balance_native === undefined ? "—" : <NativeBalance supplier={supplier} />,
    note:
      days === undefined ? undefined : days < shortDays ? (
        <Text as="span" tone="warn">
          {t("upstream.detail.balanceShort", { count: days })}
        </Text>
      ) : (
        t("upstream.detail.balanceDays", { count: days })
      ),
  };
}

// A relay's groups: taken in, of those it lists now.
function groupsItem(t: T, { groups }: SupplierView): StripItem {
  const listed = groups.filter((group) => group.present);
  const taken = listed.filter((group) => group.selected).length;
  return {
    key: "groups",
    label: t("upstream.detail.groups"),
    value: String(taken),
    suffix: `/ ${listed.length}`,
    note: t("upstream.detail.groupsNote", { taken, all: listed.length }),
  };
}

// A custom API's or a cloud account's line: its name, and a cloud's regions, from the credentials that work.
function lineItem(t: T, { supplier, groups, credentials }: SupplierView): StripItem {
  const regions = credentials.flatMap((credential) =>
    credential.status === "active" && credential.region ? [credential.region] : [],
  );
  const cloud = modeOf(supplier) === "cloud" && regions.length > 0;
  const lines = groups.filter((group) => group.selected).map((group) => group.name);
  return {
    key: "lines",
    label: t(cloud ? "upstream.detail.regions" : "upstream.detail.lines"),
    value: String(cloud ? regions.length : lines.length),
    note: t("upstream.detail.linesNote", { names: (cloud ? regions : lines).join("、") }),
  };
}
