import { consoleApi, unwrap } from "@axiom/api";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import s from "./feedback.module.css";
import { Overlay } from "./overlay";

// The three things a visitor can tell us (topbar design 「需要的数据」「反馈」): a model the site lacks (with the search's
// words), a language it lacks, and a number on a page that is wrong or unclear (with the page and the model on it).
export type FeedbackKind = "model" | "language" | "data";
export type FeedbackAsk = { kind: FeedbackKind; text?: string; modelId?: string };

type Body = { kind: FeedbackKind; text: string; page: string; model_id?: string };
// The feedback operation comes with the models API (POST /api/console/v1/feedback); until its contract is generated
// the call is typed here, through the same client, so it carries the session's CSRF token like every write.
const post = consoleApi.POST as unknown as (path: string, init: { body: Body }) => Parameters<typeof unwrap>[0];
export const sendFeedback = (body: Body) => unwrap(post("/api/console/v1/feedback", { body }));

// FeedbackForm is the form ask opens: a box for what to say, filled with the search's words, and the page's address
// and the model sent with it. After sending it thanks the visitor; a failed send says so and keeps the words.
export function FeedbackForm({ ask, onClose }: { ask: FeedbackAsk | null; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Overlay open={ask !== null} onClose={onClose} label={t(`feedback.title.${ask?.kind ?? "model"}`)} look="dialog">
      {ask ? <Form ask={ask} onClose={onClose} /> : null}
    </Overlay>
  );
}

function Form({ ask, onClose }: { ask: FeedbackAsk; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(ask.text ?? "");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (state === "sending" || !text.trim()) return;
    setState("sending");
    sendFeedback({ kind: ask.kind, text: text.trim(), page: (window.location.pathname + window.location.search).slice(0, 500), model_id: ask.modelId }).then(
      () => setState("sent"),
      () => setState("failed"),
    );
  };
  if (state === "sent")
    return (
      <div className={s.form}>
        <p className={s.title}>{t("feedback.sent")}</p>
        <div className={s.actions}>
          <button type="button" className={s.primary} onClick={onClose}>
            {t("feedback.done")}
          </button>
        </div>
      </div>
    );
  return (
    <form className={s.form} onSubmit={submit}>
      <label htmlFor={id} className={s.title}>
        {t(`feedback.title.${ask.kind}`)}
      </label>
      <textarea
        id={id}
        className={s.text}
        value={text}
        maxLength={2000}
        rows={4}
        placeholder={t(`feedback.placeholder.${ask.kind}`)}
        onChange={(event) => setText(event.target.value)}
      />
      {state === "failed" ? (
        <p className={s.error} role="alert">
          {t("feedback.failed")}
        </p>
      ) : null}
      <div className={s.actions}>
        <button type="button" className={s.quiet} onClick={onClose}>
          {t("feedback.cancel")}
        </button>
        <button type="submit" className={s.primary} disabled={!text.trim()} aria-busy={state === "sending"}>
          {t("feedback.send")}
        </button>
      </div>
    </form>
  );
}
