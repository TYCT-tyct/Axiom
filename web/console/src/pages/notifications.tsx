import { consoleApi, type Schemas, unwrap } from "@axiom/api";
import { claimSession, holdsIdentity, useErrors } from "@axiom/app";
import DesktopNotify from "@axiom/boards/AxApp/regions/Notify";
import DesktopNotifyEn from "@axiom/boards/AxApp/regions/Notify.en";
import DesktopNotifyZh from "@axiom/boards/AxApp/regions/Notify.zh";
import PhoneNotify from "@axiom/boards/AxAppPhone/regions/Notify";
import PhoneNotifyEn from "@axiom/boards/AxAppPhone/regions/Notify.en";
import PhoneNotifyZh from "@axiom/boards/AxAppPhone/regions/Notify.zh";
import { siteQuery } from "@axiom/login";
import { Button, DataState, FormError, Notice, parseMoney, readStored, usePageTitle, writeStored } from "@axiom/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { notificationPreferencesQuery } from "../queries";
import { boardPageStyle, clickedRowIndex, makeBoardT, useBoardInputs, useEnglish, useWide } from "./account-board";
import { AccountActionCard, AccountInputsCard } from "./account-cards";
import {
  buildDeliveryRows,
  buildMessageLanguageRows,
  buildNotificationSwitches,
  inboxKinds,
  inboxOffChange,
  initialSettings,
  type NotificationSettings,
  optionalSwitchChanges,
  putPreferences,
  toggledInboxOff,
} from "./notifications-data";
import "../locales/lazy/notifications";

export { initialSettings, optionalSwitchChanges, putPreferences };

export default function Notifications() {
  const { t } = useTranslation();
  const preferences = useQuery(notificationPreferencesQuery);
  const site = useQuery(siteQuery);
  usePageTitle(t("nav.notifications"));
  useEffect(() => {
    if (preferences.data) rememberSwitches(preferences.data);
  }, [preferences.data]);

  return (
    <DataState
      query={preferences}
      skeleton={<NotificationsBoard preferences={loadingPreferences()} currency={site.data?.currency} />}
    >
      {(data) => <NotificationsBoard preferences={data} currency={site.data?.currency} />}
    </DataState>
  );
}

// The switches a node adds after the first three, which an older node leaves out. The page remembers which ones the node
// last answered with, so its loading look has the rows the page will have and nothing under them jumps; before any
// answer it draws the three every node has, as an older node answers with those only.
const newerSwitches = ["spend_anomaly", "new_location", "key_leak", "key_expiring"] as const;
const switchesKey = "axiom.notifications.switches";

function rememberSwitches(preferences: Schemas["NotificationPreferences"]) {
  writeStored(switchesKey, newerSwitches.filter((key) => preferences[key] !== undefined).join(","));
}

// What the page is drawn with in the loading look: the switches it last had, and values of a usual length.
function loadingPreferences(): Schemas["NotificationPreferences"] {
  const stored = readStored(switchesKey)?.split(",");
  const shown = newerSwitches.filter((key) => stored?.includes(key));
  return {
    low_balance: true,
    top_up: true,
    factor_changed: true,
    ...Object.fromEntries(shown.map((key) => [key, true])),
    inbox_off: [],
    threshold: "10000000000",
    webhook_url: "https://hooks.example.com/axiom",
    language: "zh",
  };
}

function useNotificationForm(preferences: Schemas["NotificationPreferences"]) {
  const client = useQueryClient();
  const [settings, setSettings] = useState<NotificationSettings>(() => initialSettings(preferences));
  const [outcome, setOutcome] = useState<"saved" | "partial" | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const draftVersion = useRef(0);
  const amount = parseMoney(settings.threshold);

  const editSettings = (update: (held: NotificationSettings) => NotificationSettings) => {
    draftVersion.current += 1;
    setOutcome(null);
    setSettings(update);
  };

  const inputs = useBoardInputs({
    threshold: { inputMode: "decimal" },
    webhook: { type: "url", maxLength: 2048, autoComplete: "off", placeholder: "https://" },
  });

  useEffect(() => {
    inputs.setValue("threshold", settings.threshold);
    inputs.setValue("webhook", settings.webhook);
  }, [inputs, settings.threshold, settings.webhook]);

  const save = useMutation({
    onMutate: () => ({ claim: claimSession(client), version: draftVersion.current }),
    mutationFn: () =>
      putPreferences(
        {
          low_balance: settings.lowBalance,
          top_up: settings.topUp,
          factor_changed: settings.factorChanged,
          ...optionalSwitchChanges(settings, preferences),
          ...inboxOffChange(settings, preferences),
          threshold: amount ?? "0",
          webhook_url: settings.webhook.trim(),
          language: settings.language,
        },
        (body) => unwrap(consoleApi.PUT("/api/console/v1/notification-preferences", { body })),
      ),
    onSuccess: ({ data, optionalSaved }, _vars, context) => {
      if (!context?.claim || !holdsIdentity(client, context.claim.identity)) return;
      client.setQueryData(notificationPreferencesQuery.queryKey, data);
      setFailure(null);
      if (context.version === draftVersion.current) setOutcome(optionalSaved ? "saved" : "partial");
      if (!optionalSaved) {
        setSettings((held) => ({
          ...held,
          spendAnomaly: undefined,
          newLocation: undefined,
          keyLeak: undefined,
          keyExpiring: undefined,
        }));
      }
    },
    onError: (err, _vars, context) => {
      if (!context?.claim || !holdsIdentity(client, context.claim.identity)) return;
      setFailure(err);
      setOutcome(null);
    },
  });

  return { settings, editSettings, amount, inputs, save, outcome, clearOutcome: () => setOutcome(null), failure };
}

function NotificationsBoard({
  preferences,
  currency,
}: {
  preferences: Schemas["NotificationPreferences"];
  currency: string | undefined;
}) {
  const { t } = useTranslation();
  const wide = useWide();
  const english = useEnglish();
  const errors = useErrors();
  const form = useNotificationForm(preferences);
  const NotifyRegion = wide ? DesktopNotify : PhoneNotify;
  const { keys: switchKeys, rows: switchRows } = buildNotificationSwitches(t, form.settings);
  const rowStyle = wide
    ? "grid-template-columns: minmax(0, 1fr) 64px 96px;"
    : "grid-template-columns: minmax(0, 1fr) 52px 72px;";

  return (
    <>
      {form.outcome ? (
        <Notice action={<Button onClick={form.clearOutcome}>{t("notifications.dismiss")}</Button>}>
          {t(form.outcome === "partial" ? "notifications.savedPartial" : "notifications.saved")}
        </Notice>
      ) : null}
      {form.amount === null ? <FormError>{t("notifications.thresholdInvalid")}</FormError> : null}
      {form.failure ? <FormError>{errors.message(form.failure)}</FormError> : null}
      <NotifyRegion
        t={makeBoardT(english, wide ? DesktopNotifyEn : PhoneNotifyEn, wide ? DesktopNotifyZh : PhoneNotifyZh, {
          m512b281f73: t("notifications.description"),
          m3d708e8e8b: t("notifications.channelHeader"),
          m36e623b19e: t("notifications.inAppHeader"),
        })}
        values={{
          pageStyle: boardPageStyle(wide, { first: true }),
          rowStyle,
          toggleDisabled: form.save.isPending,
          onToggle: (event) => {
            if (form.save.isPending) return;
            const key = switchKeys[clickedRowIndex(event.target)];
            if (key) form.editSettings((held) => ({ ...held, [key]: !held[key] }));
          },
          onToggleInApp: (event) => {
            if (form.save.isPending) return;
            const kind = inboxKinds[switchKeys[clickedRowIndex(event.target)] ?? ""];
            if (kind) form.editSettings((held) => ({ ...held, inboxOff: toggledInboxOff(held.inboxOff, kind) }));
          },
        }}
        rows={{ notifications0: switchRows }}
      />
      <NotificationsDelivery wide={wide} english={english} currency={currency} form={form} />
    </>
  );
}

function NotificationsDelivery({
  wide,
  english,
  currency,
  form,
}: {
  wide: boolean;
  english: boolean;
  currency: string | undefined;
  form: ReturnType<typeof useNotificationForm>;
}) {
  const { t } = useTranslation();
  const invalid = form.amount === null;
  const submitSave = () => {
    if (!invalid && !form.save.isPending) form.save.mutate();
  };

  return (
    <>
      <AccountInputsCard
        wide={wide}
        english={english}
        inputRef={form.inputs.inputRef}
        disabled={form.save.isPending}
        onInput={(event: SyntheticEvent) => {
          if (form.save.isPending || !(event.target instanceof HTMLInputElement)) return;
          const { value, dataset } = event.target;
          if (dataset.k === "threshold") form.editSettings((h) => ({ ...h, threshold: value }));
          else if (dataset.k === "webhook") form.editSettings((h) => ({ ...h, webhook: value }));
        }}
        onKeyDown={(event: SyntheticEvent) => {
          if ((event as unknown as KeyboardEvent).key === "Enter") {
            event.preventDefault();
            submitSave();
          }
        }}
        rows={buildDeliveryRows(t, form.settings, currency, invalid)}
      />
      <AccountActionCard
        wide={wide}
        english={english}
        title={t("notifications.language")}
        rowDisabled={form.save.isPending}
        onRowAction={(event) => {
          if (form.save.isPending) return;
          form.editSettings((held) => ({ ...held, language: clickedRowIndex(event.target) === 0 ? "zh" : "en" }));
        }}
        rows={buildMessageLanguageRows(t, form.settings.language)}
      />
      <AccountActionCard
        wide={wide}
        english={english}
        title={t("notifications.saveTitle")}
        last
        rowDisabled={form.save.isPending || invalid}
        onRowAction={submitSave}
        rows={[
          {
            key: "save",
            kind: "1",
            f0: "qses",
            f1: t("notifications.save"),
            f2: t("notifications.saveHint"),
            f3: "button",
            f4: "btn pri sm ",
            f5: form.save.isPending ? t("notifications.saving") : t("notifications.save"),
          },
        ]}
      />
    </>
  );
}
