import { accountKey } from "@axiom/app";
import { PageTabs } from "@axiom/boards/ds";
import { ActionButton, Text, useFormat } from "@axiom/ui";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { usePending } from "./pending";

// The two tabs of 运维监控 (adTabDef.ops): the overview and the alerts. Each is a page of its own, so an old link to
// /alert-events, the bell and the palette still land on the alerts, and the tab bar is the same on both.
export function MonitorTabs({ current }: { current: "overview" | "alerts" }) {
  const { t } = useTranslation("monitor");
  const navigate = useNavigate();
  const { alerts } = usePending();
  return (
    <PageTabs
      label={t("tabs")}
      items={[
        {
          label: t("overview"),
          current: current === "overview",
          href: "/monitor",
          onSelect: () => navigate({ to: "/monitor", search: { window: "1h" } }),
        },
        {
          label: t("alerts"),
          count: alerts,
          current: current === "alerts",
          href: "/alert-events",
          onSelect: () => navigate({ to: "/alert-events" }),
        },
      ]}
    />
  );
}

// When the page's list was read and a button to read the admin's lists again (the design's 13:58 更新 beside the
// page's actions); read names the query whose fetch turns the button busy.
export function Freshness({ readAt, read }: { readAt: number; read: string }) {
  const { t } = useTranslation("monitor");
  const format = useFormat();
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: [accountKey, read] }) > 0;
  return (
    <>
      {readAt ? (
        <Text as="span" size="sm" tone="faint" numeric>
          {t("updated", { time: format.hour(new Date(readAt)) })}
        </Text>
      ) : null}
      <ActionButton
        variant="gho"
        size="sm"
        icon="refresh"
        aria-label={t("refresh")}
        pending={fetching}
        onClick={() => void queryClient.invalidateQueries({ queryKey: [accountKey] })}
      />
    </>
  );
}
