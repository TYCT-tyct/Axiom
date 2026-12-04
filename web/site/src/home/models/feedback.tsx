import { ApiError, consoleApi, type Schemas, unwrapEmpty } from "@axiom/api";
import { ActionButton, Dialog, FormError, TextAreaField } from "@axiom/ui";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import s from "./feedback.module.css";

// The feedback form every models page opens (sendFeedback): a model the visitor did not find, carrying what they
// searched for, or a page whose numbers are wrong or unclear, carrying the page's address and the model it shows. The
// server records the account when a session comes with it.
export type FeedbackAbout = { kind: "model"; search?: string } | { kind: "data"; model?: string };

type State = "idle" | "sending" | "sent" | { failed: string };

export function FeedbackDialog({ about, onClose }: { about: FeedbackAbout; onClose: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(about.kind === "model" ? (about.search ?? "") : "");
  const [state, setState] = useState<State>("idle");
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || state === "sending") return;
    setState("sending");
    const body: Schemas["FeedbackRequest"] = {
      kind: about.kind,
      text: text.trim().slice(0, 2000),
      page: `${window.location.pathname}${window.location.search}`.slice(0, 500),
      model_id: about.kind === "data" ? about.model : undefined,
    };
    unwrapEmpty(consoleApi.POST("/api/console/v1/feedback", { body })).then(
      () => setState("sent"),
      (error: unknown) =>
        setState({
          failed: t(
            error instanceof ApiError && error.status === 429
              ? "modelList.feedback.limited"
              : "modelList.feedback.failed",
          ),
        }),
    );
  };
  const title = t(about.kind === "model" ? "modelList.feedback.modelTitle" : "modelList.feedback.title");
  return (
    <Dialog title={title} onClose={onClose}>
      {state === "sent" ? (
        <p className={s.done} role="status">
          {t("modelList.feedback.sent")}
        </p>
      ) : (
        <form className={s.form} onSubmit={send}>
          <TextAreaField
            label={t("modelList.feedback.label")}
            value={text}
            maxLength={2000}
            placeholder={t(
              about.kind === "model" ? "modelList.feedback.modelPlaceholder" : "modelList.feedback.placeholder",
            )}
            onChange={(event) => setText(event.target.value)}
          />
          {about.kind === "data" ? (
            <p className={s.note}>
              {t("modelList.feedback.page", { model: about.model ? t("modelList.feedback.withModel") : "" })}
            </p>
          ) : null}
          {typeof state === "object" ? <FormError>{state.failed}</FormError> : null}
          <div className={s.actions}>
            <ActionButton variant="pri" type="submit" pending={state === "sending"} disabled={!text.trim()}>
              {t(state === "sending" ? "modelList.feedback.sending" : "modelList.feedback.send")}
            </ActionButton>
          </div>
        </form>
      )}
    </Dialog>
  );
}

// The line at the foot of every models page: where to say a number is wrong, and the site's name.
export function PageFoot({ model, site }: { model?: string; site: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <footer className={s.foot}>
      <p>
        {t("modelList.feedback.line")}
        <button type="button" className={s.link} onClick={() => setOpen(true)}>
          {t("modelList.feedback.link")}
        </button>
      </p>
      <span>{t("modelList.feedback.copyright", { year: new Date().getFullYear(), site })}</span>
      {open ? <FeedbackDialog about={{ kind: "data", model }} onClose={() => setOpen(false)} /> : null}
    </footer>
  );
}

// The list's「没有你要的模型？告诉我们」, which opens the same form for a model, carrying the search.
export function AskLink({ search }: { search: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={s.link} onClick={() => setOpen(true)}>
        {t("modelList.list.ask")}
      </button>
      {open ? <FeedbackDialog about={{ kind: "model", search }} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
