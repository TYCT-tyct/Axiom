import type { Schemas } from "@axiom/api";
import { readForm, useErrors } from "@axiom/app";
import { SegmentedControl, Stack, TextField } from "@axiom/ui";
import type { TFunction } from "i18next";
import { type FormEvent, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Invalid } from "./key-form";
import "./locales/lazy/keys";

// The new-key dialog as the board draws it (nk* in AxApp/regions.css): the monthly allowance as one segmented choice with
// its helper line, and everything else folded under a bordered 更多限制 row that says in a line what it holds. The
// fields in the fold are the form's own, so they stay mounted while it is shut.

type Reset = Schemas["LimitReset"] | "";
type Choice = "50" | "100" | "300" | "default" | "own";
const choices: Choice[] = ["50", "100", "300", "default", "own"];

function allowanceHint(t: TFunction, choice: Choice, unit: string | undefined, unavailable: boolean, period: string) {
  if (choice === "default") return t("keys.form.limitHintCreate");
  if (unit) return t(`keys.form.allowanceHint.${period as "never"}`);
  return unavailable ? t("keys.form.limitCurrencyFailed") : t("keys.form.limitCurrencyLoading");
}

// CreateLimit is the allowance. The API has no explicit "unlimited": a call key made without a limit gets the site's
// default, so the board's 不限 is that default here, named for what it is. The reset period lives in the fold and
// decides the words: the board says 每月 because its keys reset on the 1st.
function CreateLimit({
  unit,
  unavailable,
  invalid,
  error,
  reset,
}: {
  unit: string | undefined;
  unavailable: boolean;
  invalid: Invalid;
  error: unknown;
  reset: Reset;
}) {
  const { t, i18n } = useTranslation();
  const errors = useErrors();
  const [choice, setChoice] = useState<Choice>("default");
  const money = (amount: number) =>
    unit
      ? new Intl.NumberFormat(i18n.language, { style: "currency", currency: unit, maximumFractionDigits: 0 }).format(
          amount,
        )
      : String(amount);
  const period = reset || "never";
  const bad = invalid === "limit" ? t("keys.form.limitInvalid") : errors.field(error, "spend_limit");
  const hint = allowanceHint(t, choice, unit, unavailable, period);
  const fixed = choice === "own" || choice === "default" ? "" : choice;
  return (
    <div className="nkf">
      <span className="nkl">{t(`keys.form.allowance.${choice === "default" ? "never" : period}`)}</span>
      <SegmentedControl
        label={t("keys.form.allowance.never")}
        value={choice}
        options={choices.map((value) => ({
          value,
          label:
            value === "default"
              ? t("keys.form.siteDefault")
              : value === "own"
                ? t("keys.form.own")
                : money(Number(value)),
        }))}
        onChange={setChoice}
      />
      {choice === "own" ? (
        <TextField
          label={t("keys.form.limit", { currency: unit ?? "" })}
          name="spend_limit"
          inputMode="decimal"
          autoComplete="off"
          disabled={!unit}
        />
      ) : (
        <input type="hidden" name="spend_limit" value={fixed} />
      )}
      <div className={bad ? "nkerr" : "nkhint"}>{bad ?? hint}</div>
    </div>
  );
}

// What the fold holds, in a line: the models, the expiry and the addresses, as the board's row says them.
function summaryOf(form: HTMLFormElement, t: TFunction) {
  const values = readForm(form);
  const count = (text: string | undefined) => (text ?? "").split(/\r?\n/).filter((line) => line.trim()).length;
  const models = count(values.models);
  const reset = values.limit_reset as Reset;
  return [
    reset ? t(`keys.reset.${reset}`) : null,
    models ? t("keys.board.modelCount", { count: models }) : t("keys.board.allModels"),
    values.expires_at ? t("keys.form.hasExpiry") : t("keys.form.neverExpires"),
    count(values.ip_allow) ? t("keys.board.ipRestricted") : t("keys.board.anyIp"),
  ]
    .filter(Boolean)
    .join(t("keys.form.joiner"));
}

function More({ forceOpen, children }: { forceOpen: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<string | undefined>();
  const shown = open || forceOpen;
  const update = (event: FormEvent<HTMLElement>) => {
    const form = event.currentTarget.closest("form");
    if (form) setSummary(summaryOf(form, t));
  };
  return (
    <div className="nkmore" onInput={update} onChange={update}>
      <button type="button" className="nkmh" aria-expanded={shown} onClick={() => setOpen(!shown)}>
        <b>{t("keys.form.more")}</b>
        <span>{summary ?? t("keys.form.moreSummary")}</span>
        <em>{shown ? t("keys.form.collapse") : t("keys.form.expand")}</em>
      </button>
      <div className="nkmb" hidden={!shown} style={{ padding: "0 16px 16px" }}>
        <Stack>{children}</Stack>
      </div>
    </div>
  );
}

// CreateFields is a new key's limit and the fold; details are the folded fields and resetField the period's select, which
// reports its choice so the allowance's words stay true for it.
export function CreateFields({
  unit,
  unavailable,
  invalid,
  error,
  details,
  resetField,
}: {
  unit: string | undefined;
  unavailable: boolean;
  invalid: Invalid;
  error: unknown;
  details: ReactNode;
  resetField: (onChange: (value: Reset) => void) => ReactNode;
}) {
  const [reset, setReset] = useState<Reset>("");
  return (
    <>
      <CreateLimit unit={unit} unavailable={unavailable} invalid={invalid} error={error} reset={reset} />
      <More forceOpen={invalid === "rate" || invalid === "expires" || Boolean(error)}>
        {resetField(setReset)}
        {details}
      </More>
    </>
  );
}
