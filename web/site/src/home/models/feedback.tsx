import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type FeedbackAsk, FeedbackForm } from "../feedback";
import s from "./feedback.module.css";

// The two ways into the site's feedback form (home/feedback.tsx) on the models pages: the line at the foot of every page,
// which sends the page and the model it shows, and the list's「没有你要的模型？告诉我们」, which sends the search.

export function PageFoot({ model, site }: { model?: string; site: string }) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState<FeedbackAsk | null>(null);
  return (
    <footer className={s.foot}>
      <p>
        {t("modelList.feedback.line")}
        <button type="button" className={s.link} onClick={() => setAsk({ kind: "data", modelId: model })}>
          {t("modelList.feedback.link")}
        </button>
      </p>
      <span>{t("modelList.feedback.copyright", { year: new Date().getFullYear(), site })}</span>
      <FeedbackForm ask={ask} onClose={() => setAsk(null)} />
    </footer>
  );
}

export function AskLink({ search }: { search: string }) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState<FeedbackAsk | null>(null);
  return (
    <>
      <button type="button" className={s.link} onClick={() => setAsk({ kind: "model", text: search })}>
        {t("modelList.list.ask")}
      </button>
      <FeedbackForm ask={ask} onClose={() => setAsk(null)} />
    </>
  );
}
