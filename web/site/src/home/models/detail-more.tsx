import { classes, Icon } from "@axiom/ui";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Entry } from "./catalog";
import s from "./detail-more.module.css";
import { usdText, useModelFormat } from "./format";
import type { DetailData } from "./model-detail";
import { Lede, Mark, Rows } from "./parts";
import { modelPath } from "./paths";

// 版本, 常见问题 and 同类模型.

export function VersionsSection({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const all = [entry, ...entry.older];
  return (
    <>
      <Lede>
        {t("modelList.detail.versions.lede")}
        {entry.alias ? t("modelList.detail.versions.alias", { alias: entry.alias }) : null}
      </Lede>
      <Rows
        cols="minmax(0,1.6fr) repeat(4,minmax(0,1fr))"
        head={[
          t("modelList.detail.versions.version"),
          t("modelList.detail.versions.released"),
          t("modelList.detail.versions.input"),
          t("modelList.detail.versions.output"),
          t("modelList.detail.versions.state"),
        ]}
        right={[1, 2, 3, 4]}
        rows={all.map((one) => ({
          key: one.id,
          cells: [
            <a key="id" href={modelPath(one.id)} className={s.id}>
              {one.id}
            </a>,
            format.day(one.released),
            format.price(one.input, one.free),
            format.price(one.output, one.free),
            t(one === entry ? "modelList.detail.versions.current" : "modelList.detail.versions.available"),
          ],
        }))}
      />
    </>
  );
}

// The answer about price: the vendor's prices in a sentence, then that they are the official ones.
function usePriceAnswer(entry: Entry) {
  const { t } = useTranslation();
  const format = useModelFormat();
  if (entry.free) return t("modelList.detail.faq.priceFree");
  if (!entry.input && !entry.output && !entry.search) return t("modelList.detail.faq.priceNone");
  const same = t(/[A-Za-z]/.test(entry.maker) ? "modelList.detail.price.same" : "modelList.detail.price.sameZh", {
    maker: entry.maker,
  });
  if (entry.type === "text" && entry.input && entry.output) {
    const key = entry.cacheRead ? "modelList.detail.faq.priceCache" : "modelList.detail.faq.priceText";
    const prices = { input: usdText(entry.input), output: usdText(entry.output), cache: usdText(entry.cacheRead) };
    return `${t(key, prices)}${same}`;
  }
  const price = [entry.input, entry.output, entry.search]
    .flatMap((one) => (one ? [format.price(one)] : []))
    .join(" / ");
  return `${t("modelList.detail.faq.priceOther", { price })}${same}`;
}

function useLinesAnswer(lines: readonly string[]) {
  const { t } = useTranslation();
  const named = lines.join("、");
  if (lines.length > 1) return t("modelList.detail.faq.linesText", { count: lines.length, lines: named });
  return lines.length === 1
    ? t("modelList.detail.faq.linesOne", { lines: named })
    : t("modelList.detail.faq.linesNone");
}

function useAnswers(entry: Entry) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const lines = useLinesAnswer(entry.lines);
  const answers: [string, string][] = [[t("modelList.detail.faq.price", { name: entry.name }), usePriceAnswer(entry)]];
  if (entry.context) {
    const sizes = { size: format.context(entry.context), output: format.context(entry.maxOutput) };
    answers.push([t("modelList.detail.faq.context"), t("modelList.detail.faq.contextText", sizes)]);
  }
  if (entry.type === "text") {
    const json = entry.features.includes("structured_output") ? t("modelList.detail.faq.toolsJson") : "";
    const tools = entry.features.includes("tools")
      ? `${t("modelList.detail.faq.toolsYes")}${json}`
      : t("modelList.detail.faq.toolsNo");
    const images = entry.inputs.includes("image") ? "modelList.detail.faq.imagesYes" : "modelList.detail.faq.imagesNo";
    answers.push([t("modelList.detail.faq.tools"), tools], [t("modelList.detail.faq.images"), t(images)]);
  }
  answers.push([t("modelList.detail.faq.lines"), lines]);
  answers.push([t("modelList.detail.faq.direct"), t("modelList.detail.faq.directText")]);
  return answers;
}

export function FaqSection({ entry }: { entry: Entry }) {
  const answers = useAnswers(entry);
  return (
    <div className={s.faq}>
      {answers.map(([question, answer]) => (
        <Question key={question} question={question} answer={answer} />
      ))}
    </div>
  );
}

function Question({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={classes(s.item, open && s.open)}>
      <button
        type="button"
        className={s.question}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>{question}</span>
        <Icon name="right" width="16" height="16" />
      </button>
      <div className={s.answer} id={id} inert={!open}>
        <p>{answer}</p>
      </div>
    </div>
  );
}

// The same kind of model nearest in price, at most three and, given enough, from different makers.
function similarTo(entry: Entry, entries: readonly Entry[]) {
  const cost = (x: Entry) => (x.input?.value ?? 0) + (x.output?.value ?? 0);
  const near = entries
    .filter((x) => x.id !== entry.id && x.type === entry.type)
    .sort(
      (a, b) =>
        Math.abs(cost(a) - cost(entry)) - Math.abs(cost(b) - cost(entry)) ||
        (b.stats?.tokens_week ?? 0) - (a.stats?.tokens_week ?? 0),
    );
  const picked: Entry[] = [];
  for (const x of near) {
    if (picked.length >= 3) break;
    if (near.length < 6 || !picked.some((p) => p.author === x.author)) picked.push(x);
  }
  return picked;
}

export function SimilarModels({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const similar = similarTo(data.entry, data.catalog.entries);
  if (similar.length === 0) return null;
  return (
    <section className={s.similar} aria-labelledby="h-similar">
      <h2 id="h-similar">{t("modelList.detail.section.similar")}</h2>
      <div className={s.cards}>
        {similar.map((one) => (
          <div key={one.id} className={s.card}>
            <Mark name={one.maker} />
            <div>
              <a href={modelPath(one.id)} className={s.link}>
                {one.name}
              </a>
              <code>{one.id}</code>
              <span>
                {[format.price(one.input, one.free), one.output ? format.price(one.output, one.free) : null]
                  .filter(Boolean)
                  .join(" / ")}
                {one.context ? `　${t("modelList.card.context", { size: format.context(one.context) })}` : null}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
