import { ApiError, consoleApi, type Schemas, unwrap, unwrapEmpty } from "@axiom/api";
import { accountKey, claimSession, holdsIdentity, useErrors } from "@axiom/app";
import type DesktopProfile from "@axiom/boards/AxApp/regions/Profile";
import type DesktopSecurity from "@axiom/boards/AxApp/regions/Security";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { billingPreferenceChoice, billingPreferenceChoices } from "../billing-preference";
import { timeZones } from "../display-preferences";
import { billingPreferenceQuery } from "../queries";
import { ask, type Warm } from "../warm";
import { type ThemeChoice, useBoardInputs } from "./account-board";
import "../locales/lazy/settings";

export type DisplayNameState = {
  available: boolean;
  name: string;
  registeredAt?: string;
  passwordChangedAt?: string;
};

// Read the personal account's display name and the user's dates; older backend nodes (404 or absent `name`) degrade
// cleanly, and a date the node does not know is absent.
export const displayNameQuery = queryOptions({
  queryKey: [accountKey, "profile", "name"],
  queryFn: async ({ signal }): Promise<DisplayNameState> => {
    try {
      const data = await unwrap(consoleApi.GET("/api/console/v1/profile/name", { signal }));
      return data.name === undefined
        ? { available: false, name: "" }
        : {
            available: true,
            name: data.name,
            registeredAt: data.registered_at,
            passwordChangedAt: data.password_changed_at,
          };
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return { available: false, name: "" };
      }
      throw error;
    }
  },
});

export function validateDisplayName(raw: string): "empty" | "tooLong" | null {
  const count = Array.from(raw.trim()).length;
  if (count === 0) return "empty";
  if (count > 100) return "tooLong";
  return null;
}

export function validateEmailChange(
  rawEmail: string,
  currentEmail: string,
  password: string,
): "invalid" | "unchanged" | "passwordRequired" | null {
  const email = rawEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "invalid";
  if (email.toLowerCase() === currentEmail.trim().toLowerCase()) return "unchanged";
  if (password === "") return "passwordRequired";
  return null;
}

export function initialGlyph(name: string, email: string): { glyph: string; title: string } {
  const source = (name.trim() || email.trim() || "?").trim();
  return {
    glyph: Array.from(source)[0]?.toUpperCase() ?? "?",
    title: name.trim() || email.trim(),
  };
}

type ProfileRows = Parameters<typeof DesktopProfile>[0]["rows"]["rows0"];
type SessionCardRows = Parameters<typeof DesktopSecurity>[0]["rows"]["sessions0"];

export function buildProfileRows(opts: {
  t: TFunction;
  name: string;
  email: string;
  nameAvailable: boolean;
  nameFeedback: string | null;
  registeredAt?: string;
  formatDate: (date: Date) => string;
}): ProfileRows {
  const { glyph, title } = initialGlyph(opts.name, opts.email);
  const nameHint = opts.nameAvailable
    ? (opts.nameFeedback ?? opts.t("settings.profile.nameHint"))
    : opts.t("settings.profile.nameUnavailable");
  return [
    {
      key: "avatar",
      kind: "0",
      f0: "qrow",
      f1: "qrl",
      f2: opts.t("settings.profile.avatarLabel"),
      f3: "qrc",
      f4: "qav lg",
      f5: "--p: var(--c0);",
      f6: title,
      f7: glyph,
    },
    {
      key: "name",
      kind: "2",
      f0: "qrow",
      f1: "qrl",
      f2: opts.t("settings.profile.name"),
      f3: nameHint,
      f4: "qrc",
      f5: "qin",
      f6: "name",
      f7: opts.name,
      f8: opts.t("settings.profile.name"),
    },
    {
      key: `email:${opts.email}`,
      kind: "2",
      f0: "qrow",
      f1: "qrl",
      f2: opts.t("settings.profile.email"),
      f3: opts.t("settings.profile.emailHint"),
      f4: "qrc",
      f5: "qin",
      f6: "email",
      f7: opts.email,
      f8: opts.t("settings.profile.email"),
    },
    ...(opts.registeredAt
      ? [
          {
            key: "registered",
            kind: "0" as const,
            f0: "qrow",
            f1: "qrl",
            f2: opts.t("settings.profile.registered"),
            f3: "qrc",
            f4: "",
            f5: "",
            f6: "",
            f7: opts.formatDate(new Date(opts.registeredAt)),
          },
        ]
      : []),
  ];
}

export function buildProfileActionRows(opts: {
  t: TFunction;
  nameAvailable: boolean;
  nameFeedback: string | null;
  emailSentFeedback: string | null;
}): SessionCardRows {
  const rows: Parameters<typeof DesktopSecurity>[0]["rows"]["sessions0"][number][] = [];
  if (opts.nameAvailable) {
    rows.push({
      key: "save-name",
      kind: "1",
      f0: "qses",
      f1: opts.t("settings.profile.nameSaveAction"),
      f2: opts.nameFeedback ?? opts.t("settings.profile.actionsNameHint"),
      f3: "button",
      f4: "btn sec sm ",
      f5: opts.t("settings.save"),
    });
  }
  rows.push({
    key: "change-email",
    kind: "1",
    f0: "qses",
    f1: opts.t("settings.profile.emailChangeAction"),
    f2: opts.emailSentFeedback ?? opts.t("settings.profile.actionsEmailHint"),
    f3: "button",
    f4: "btn sec sm ",
    f5: opts.t("settings.profile.emailChangeAction"),
  });
  return rows;
}

// buildChoiceRows is the rows of a card that picks one of a few choices kept in this browser: the chosen one shows a tag,
// the others a button.
export function buildChoiceRows(
  t: TFunction,
  choices: readonly { key: string; label: string; hint: string }[],
  active: string,
): SessionCardRows {
  return choices.map(({ key, label, hint }) =>
    key === active
      ? { key, kind: "0", f0: "qses", f1: label, f2: hint, f3: "qtag ok", f4: t("settings.appearance.current") }
      : {
          key,
          kind: "1",
          f0: "qses",
          f1: label,
          f2: hint,
          f3: "button",
          f4: "btn sec sm ",
          f5: t("settings.appearance.select"),
        },
  );
}

// zoneChoices is the system's zone first, then the zones the settings offer, each with the time it is there now.
export function zoneChoices(t: TFunction, language: string, now: Date) {
  const at = (zone: string) =>
    new Intl.DateTimeFormat(language, {
      timeZone: zone || undefined,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZoneName: "short",
    }).format(now);
  const system = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [
    { key: "", label: t("settings.appearance.zoneSystem", { zone: system }), hint: at("") },
    ...timeZones.map((zone) => ({ key: zone, label: zone, hint: at(zone) })),
  ];
}

export function buildThemeRows(t: TFunction, active: ThemeChoice): SessionCardRows {
  return (["system", "light", "dark"] as const).map((theme) => {
    const label = t(`settings.appearance.${theme}`);
    const hint = t(`settings.appearance.${theme}Hint`);
    return theme === active
      ? { key: theme, kind: "0", f0: "qses", f1: label, f2: hint, f3: "qtag ok", f4: t("settings.appearance.current") }
      : {
          key: theme,
          kind: "1",
          f0: "qses",
          f1: label,
          f2: hint,
          f3: "button",
          f4: "btn sec sm ",
          f5: t("settings.appearance.select"),
        };
  });
}

export function buildLanguageRows(t: TFunction, english: boolean): SessionCardRows {
  const active = english ? "en" : "zh";
  return (["zh", "en"] as const).map((lang) => {
    const label = t(`settings.appearance.${lang}`);
    const hint = t(`settings.appearance.${lang}Hint`);
    return lang === active
      ? { key: lang, kind: "0", f0: "qses", f1: label, f2: hint, f3: "qtag ok", f4: t("settings.appearance.current") }
      : {
          key: lang,
          kind: "1",
          f0: "qses",
          f1: label,
          f2: hint,
          f3: "button",
          f4: "btn sec sm ",
          f5: t("settings.appearance.select"),
        };
  });
}

export function buildBillingRows(t: TFunction, data: Schemas["BillingPreference"]): SessionCardRows {
  const active = billingPreferenceChoice(data);
  return billingPreferenceChoices.map((option) => {
    const label =
      option === "site"
        ? t("settings.billing.site", { value: t(`settings.billing.values.${data.site_default}`) })
        : t(`settings.billing.values.${option}`);
    const description =
      option === "site"
        ? t("settings.billing.hint", { fallback: t(`settings.billing.values.${data.site_default}`) })
        : t(`settings.billing.descriptions.${option}`);
    return option === active
      ? {
          key: option,
          kind: "0",
          f0: "qses",
          f1: label,
          f2: description,
          f3: "qtag ok",
          f4: t("settings.billing.active"),
        }
      : {
          key: option,
          kind: "1",
          f0: "qses",
          f1: label,
          f2: description,
          f3: "button",
          f4: "btn sec sm ",
          f5: t("settings.billing.choose"),
        };
  });
}

const nameErrorKeys = {
  empty: "settings.profile.nameEmpty",
  tooLong: "settings.profile.nameTooLong",
} as const;

function useDisplayNameMutation(
  setNameDraft: (v: string) => void,
  setNameMessage: (v: string | null) => void,
  onSaved: (v: string) => void,
) {
  const { t } = useTranslation();
  const errors = useErrors();
  const client = useQueryClient();
  return useMutation({
    onMutate: () => claimSession(client),
    mutationFn: (trimmed: string) =>
      unwrapEmpty(consoleApi.POST("/api/console/v1/profile/name", { body: { name: trimmed } })),
    onSuccess: (_res, trimmed, claim) => {
      if (!claim || !holdsIdentity(client, claim.identity)) return;
      client.setQueryData(displayNameQuery.queryKey, { available: true, name: trimmed });
      setNameDraft(trimmed);
      setNameMessage(t("settings.profile.nameSaved"));
      onSaved(trimmed);
    },
    onError: (err, _trimmed, claim) => {
      if (!claim || !holdsIdentity(client, claim.identity)) return;
      setNameMessage(errors.message(err));
    },
  });
}

function handleProfileKey(
  event: SyntheticEvent,
  handlers: {
    onNameEnter: (val: string) => void;
    onNameEscape: (el: HTMLInputElement) => void;
    onEmailEnter: () => void;
  },
) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const key = (event as unknown as KeyboardEvent).key;
  const k = event.target.dataset.k;
  if (k === "name" && key === "Enter") {
    event.preventDefault();
    handlers.onNameEnter(event.target.value);
  } else if (k === "name" && key === "Escape") {
    handlers.onNameEscape(event.target);
  } else if (k === "email" && key === "Enter") {
    event.preventDefault();
    handlers.onEmailEnter();
  }
}

function useProfileInputSync(
  nameDirty: { current: boolean },
  nameData: DisplayNameState | undefined,
  currentEmail: string,
  setNameDraft: (v: string) => void,
  setEmailDraft: (v: string) => void,
  setValue: (key: string, v: string) => void,
) {
  useEffect(() => {
    if (!nameDirty.current && nameData?.available) {
      setNameDraft(nameData.name);
      setValue("name", nameData.name);
    }
  }, [nameData?.available, nameData?.name, nameDirty, setNameDraft, setValue]);

  useEffect(() => {
    setEmailDraft(currentEmail);
    setValue("email", currentEmail);
  }, [currentEmail, setEmailDraft, setValue]);
}

function buildProfileCallbacks(opts: {
  serverName: string;
  nameDraft: string;
  nameDirty: { current: boolean };
  setNameDraft: (v: string) => void;
  setEmailDraft: (v: string) => void;
  setNameMessage: (v: string | null) => void;
  setValue: (k: string, v: string) => void;
  submitName: (raw: string) => void;
  openEmailModal: () => void;
}) {
  return {
    onInput: (event: SyntheticEvent) => {
      if (!(event.target instanceof HTMLInputElement)) return;
      if (event.target.dataset.k === "name") {
        opts.nameDirty.current = true;
        opts.setNameDraft(event.target.value);
        opts.setNameMessage(null);
      } else if (event.target.dataset.k === "email") opts.setEmailDraft(event.target.value);
    },
    onKeyDown: (event: SyntheticEvent) =>
      handleProfileKey(event, {
        onNameEnter: opts.submitName,
        onNameEscape: (el) => {
          opts.nameDirty.current = false;
          opts.setNameDraft(opts.serverName);
          opts.setValue("name", opts.serverName);
          opts.setNameMessage(null);
          el.blur();
        },
        onEmailEnter: opts.openEmailModal,
      }),
    onActionIndex: (rows: readonly { key: string }[]) => (index: number) => {
      const key = rows[index]?.key;
      if (key === "save-name") opts.submitName(opts.nameDirty.current ? opts.nameDraft : opts.serverName);
      if (key === "change-email") opts.openEmailModal();
    },
  };
}

export function useProfileActions(nameData: DisplayNameState | undefined, currentEmail: string) {
  const { t } = useTranslation();
  const [nameDraft, setNameDraft] = useState("");
  const [emailDraft, setEmailDraft] = useState(currentEmail);
  const [nameMessage, setNameMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [emailSentTo, setEmailSentTo] = useState<string | null>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const nameDirty = useRef(false);
  const serverName = nameData?.available ? nameData.name : "";
  const saveName = useDisplayNameMutation(setNameDraft, setNameMessage, (trimmed) => {
    nameDirty.current = false;
    inputs.setValue("name", trimmed);
    setBanner(t("settings.profile.nameSaved"));
  });

  function submitName(raw: string) {
    if (nameData?.available === false || saveName.isPending) return;
    const issue = validateDisplayName(raw);
    if (issue) return setNameMessage(t(nameErrorKeys[issue]));
    const trimmed = raw.trim();
    if (trimmed === serverName) {
      nameDirty.current = false;
      return setNameMessage(null);
    }
    saveName.mutate(trimmed);
  }

  const inputs = useBoardInputs({
    name: { onBlur: (el) => nameDirty.current && submitName(el.value) },
    email: { type: "email", autoComplete: "email" },
  });
  useProfileInputSync(nameDirty, nameData, currentEmail, setNameDraft, setEmailDraft, inputs.setValue);
  useEffect(() => {
    inputs.setDisabled("name", saveName.isPending || nameData?.available === false);
  }, [inputs, nameData?.available, saveName.isPending]);

  return {
    inputs,
    nameMessage,
    nameSaving: saveName.isPending,
    banner,
    clearBanner: () => setBanner(null),
    emailDraft,
    emailSentTo,
    emailModalOpen,
    setEmailModalOpen,
    ...buildProfileCallbacks({
      serverName,
      nameDraft,
      nameDirty,
      setNameDraft,
      setEmailDraft,
      setNameMessage,
      setValue: inputs.setValue,
      submitName,
      openEmailModal: () => setEmailModalOpen(true),
    }),
    onEmailSent: (address: string) => {
      setEmailSentTo(address);
      setBanner(t("settings.profile.emailSent", { email: address }));
      setEmailModalOpen(false);
    },
  };
}

// the settings page's first screen, for its route's loader (warm.ts)
export const warmSettings: Warm = (client) => ask(client, [displayNameQuery, billingPreferenceQuery]);
