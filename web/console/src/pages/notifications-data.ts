import { ApiError, type Schemas } from "@axiom/api";
import type DesktopNotify from "@axiom/boards/AxApp/regions/Notify";
import type DesktopProfile from "@axiom/boards/AxApp/regions/Profile";
import type DesktopSecurity from "@axiom/boards/AxApp/regions/Security";
import { moneyInput } from "@axiom/ui";
import type { TFunction } from "i18next";

export type NotificationSettings = {
  lowBalance: boolean;
  threshold: string;
  topUp: boolean;
  factorChanged: boolean;
  spendAnomaly?: boolean;
  newLocation?: boolean;
  keyLeak?: boolean;
  keyExpiring?: boolean;
  // The kinds kept out of the inbox (the 站内 column): a kind not in the list is on.
  inboxOff: string[];
  webhook: string;
  language: "en" | "zh";
};

export type NotificationSwitchKey =
  | "lowBalance"
  | "topUp"
  | "factorChanged"
  | "spendAnomaly"
  | "newLocation"
  | "keyLeak"
  | "keyExpiring";

// The notice kind each row's 站内 switch stands for; the email switches are the preferences' own fields. A row not named
// here (a switch a node adds later) has an email switch only.
export const inboxKinds: Record<string, string> = {
  lowBalance: "low_balance",
  topUp: "top_up",
  factorChanged: "factor_changed",
  spendAnomaly: "spend_anomaly",
  newLocation: "new_location",
  keyLeak: "key_leaked",
  keyExpiring: "key_expiring",
};

// toggledInboxOff turns a kind's inbox switch the other way, keeping the list sorted so two writers compare equal.
export function toggledInboxOff(off: readonly string[], kind: string): string[] {
  return (off.includes(kind) ? off.filter((k) => k !== kind) : [...off, kind]).sort();
}

// inboxOffChange asks to change the set only when the user did: an echo of a stored value would overwrite another tab.
export function inboxOffChange(
  settings: NotificationSettings,
  stored: Schemas["NotificationPreferences"],
): { inbox_off?: string[] } {
  const was = [...(stored.inbox_off ?? [])].sort();
  const now = [...settings.inboxOff].sort();
  return was.length === now.length && was.every((kind, i) => kind === now[i]) ? {} : { inbox_off: now };
}

// The switches a node may not have yet: each is a field of its own in the request, and a setting of this page.
const optionalSwitches = [
  { field: "spend_anomaly", setting: "spendAnomaly" },
  { field: "new_location", setting: "newLocation" },
  { field: "key_leak", setting: "keyLeak" },
  { field: "key_expiring", setting: "keyExpiring" },
] as const;

// optionalSwitchChanges asks to change a switch only when the node advertised the preference and the value differs
// from the stored one. A node that predates it rejects the unknown field, and an echo would overwrite another tab.
export function optionalSwitchChanges(
  settings: NotificationSettings,
  stored: Schemas["NotificationPreferences"],
): Partial<Record<(typeof optionalSwitches)[number]["field"], boolean>> {
  const changes: Partial<Record<(typeof optionalSwitches)[number]["field"], boolean>> = {};
  for (const { field, setting } of optionalSwitches) {
    const value = settings[setting];
    if (value !== undefined && value !== stored[field]) {
      changes[field] = value;
    }
  }
  return changes;
}

// putPreferences retries without the optional switches on 400/422 and reports optionalSaved: false if they were
// dropped or ignored.
export async function putPreferences(
  body: Schemas["NotificationPreferencesRequest"],
  send: (body: Schemas["NotificationPreferencesRequest"]) => Promise<Schemas["NotificationPreferences"]>,
): Promise<{ data: Schemas["NotificationPreferences"]; optionalSaved: boolean }> {
  const sent = optionalSwitches.filter(({ field }) => body[field] !== undefined);
  try {
    const data = await send(body);
    return { data, optionalSaved: sent.every(({ field }) => data[field] !== undefined) };
  } catch (error) {
    if (sent.length === 0 || !(error instanceof ApiError)) {
      throw error;
    }
    if (error.status !== 400 && error.status !== 422) {
      throw error;
    }
    const rest = { ...body };
    for (const { field } of sent) delete rest[field];
    const data = await send(rest);
    return { data, optionalSaved: false };
  }
}

export function initialSettings(preferences: Schemas["NotificationPreferences"]): NotificationSettings {
  return {
    lowBalance: preferences.low_balance ?? true,
    threshold: moneyInput(preferences.threshold ?? "0"),
    topUp: preferences.top_up ?? true,
    factorChanged: preferences.factor_changed ?? true,
    spendAnomaly: preferences.spend_anomaly,
    newLocation: preferences.new_location,
    keyLeak: preferences.key_leak,
    keyExpiring: preferences.key_expiring,
    inboxOff: [...(preferences.inbox_off ?? [])],
    webhook: preferences.webhook_url ?? "",
    language: preferences.language ?? "en",
  };
}

type NotifyRows = Parameters<typeof DesktopNotify>[0]["rows"]["notifications0"];
type DeliveryRows = Parameters<typeof DesktopProfile>[0]["rows"]["rows0"];
type SessionRows = Parameters<typeof DesktopSecurity>[0]["rows"]["sessions0"];

const inboxOn = (settings: NotificationSettings, key: string) => {
  const kind = inboxKinds[key];
  return kind === undefined || !settings.inboxOff.includes(kind);
};

export function buildNotificationSwitches(
  t: TFunction,
  settings: NotificationSettings,
): { keys: NotificationSwitchKey[]; rows: NotifyRows } {
  const specs: { key: NotificationSwitchKey; title: string; hint: string; on: boolean }[] = [
    {
      key: "lowBalance",
      title: t("notifications.lowBalance"),
      hint: t("notifications.lowBalanceHint"),
      on: settings.lowBalance,
    },
    { key: "topUp", title: t("notifications.topUp"), hint: t("notifications.topUpHint"), on: settings.topUp },
    {
      key: "factorChanged",
      title: t("notifications.factorChanged"),
      hint: t("notifications.factorChangedHint"),
      on: settings.factorChanged,
    },
  ];
  if (settings.spendAnomaly !== undefined) {
    specs.push({
      key: "spendAnomaly",
      title: t("notifications.spendAnomaly"),
      hint: t("notifications.spendAnomalyHint"),
      on: settings.spendAnomaly,
    });
  }
  if (settings.newLocation !== undefined) {
    specs.push({
      key: "newLocation",
      title: t("notifications.newLocation"),
      hint: t("notifications.newLocationHint"),
      on: settings.newLocation,
    });
  }
  if (settings.keyLeak !== undefined) {
    specs.push({
      key: "keyLeak",
      title: t("notifications.keyLeak"),
      hint: t("notifications.keyLeakHint"),
      on: settings.keyLeak,
    });
  }
  if (settings.keyExpiring !== undefined) {
    specs.push({
      key: "keyExpiring",
      title: t("notifications.keyExpiring"),
      hint: t("notifications.keyExpiringHint"),
      on: settings.keyExpiring,
    });
  }
  const rows: Parameters<typeof DesktopNotify>[0]["rows"]["notifications0"][number][] = specs.map((item) => ({
    key: item.key,
    kind: "0",
    f0: "qnt ",
    f1: item.title,
    f2: item.hint,
    f3: "button",
    f4: item.on ? "sw2 qsw on" : "sw2 qsw ",
    f5: `${item.title} ${t(item.on ? "notifications.switchStateOn" : "notifications.switchStateOff")}`,
    // The in-app column: on until the kind is in the user's list of kinds kept out of the inbox.
    f6: "button",
    f7: inboxOn(settings, item.key) ? "sw2 qsw on" : "sw2 qsw ",
    f8: `${item.title} ${t("notifications.inApp")} ${t(inboxOn(settings, item.key) ? "notifications.switchStateOn" : "notifications.switchStateOff")}`,
  }));
  return { keys: specs.map((item) => item.key), rows };
}

export function buildDeliveryRows(
  t: TFunction,
  settings: NotificationSettings,
  currency: string | undefined,
  invalidThreshold: boolean,
): DeliveryRows {
  return [
    {
      key: "threshold",
      kind: "2",
      f0: "qrow",
      f1: "qrl",
      f2: t("notifications.threshold"),
      f3: invalidThreshold
        ? t("notifications.thresholdInvalid")
        : t("notifications.thresholdHint", { currency: currency ?? t("notifications.siteCurrency") }),
      f4: "qrc",
      f5: "qin",
      f6: "threshold",
      f7: settings.threshold,
      f8: t("notifications.threshold"),
    },
    {
      key: "webhook",
      kind: "2",
      f0: "qrow",
      f1: "qrl",
      f2: t("notifications.webhook"),
      f3: t("notifications.webhookHint"),
      f4: "qrc",
      f5: "qin",
      f6: "webhook",
      f7: settings.webhook,
      f8: t("notifications.webhook"),
    },
  ];
}

export function buildMessageLanguageRows(t: TFunction, selected: "zh" | "en"): SessionRows {
  const langs: readonly ("zh" | "en")[] = ["zh", "en"];
  return langs.map((lang) => {
    const title = lang === "zh" ? t("notifications.languageZh") : t("notifications.languageEn");
    const hint = t("notifications.languageHint");
    return lang === selected
      ? { key: lang, kind: "0", f0: "qses", f1: title, f2: hint, f3: "qtag ok", f4: t("notifications.activeTag") }
      : {
          key: lang,
          kind: "1",
          f0: "qses",
          f1: title,
          f2: hint,
          f3: "button",
          f4: "btn sec sm ",
          f5: t("notifications.choose"),
        };
  });
}
