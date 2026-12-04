import { Glyph, shared } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { type Entry, features, inputKinds, outputKinds } from "./catalog";
import s from "./detail-abilities.module.css";
import type { DetailData } from "./model-detail";
import { Lede, Pending } from "./parts";

// 评测 and 能力. Evaluation scores have no source yet (ModelEvaluation is never sent): the section says so with「待定」
// and draws no number; when a node sends them, the five scores and the model's place among the site's text models show.

const items = ["coding", "reasoning", "math", "long_context", "chinese"] as const;

export function EvalsSection({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const scores = data.stats.data?.evaluation ?? data.entry.stats?.evaluation;
  const texts = data.catalog.entries.filter((entry) => entry.type === "text" && !entry.free).length;
  if (!scores) {
    return (
      <p className={s.pending}>
        <Pending />
        {t("modelList.detail.evals.pending")}
      </p>
    );
  }
  return (
    <>
      <Lede>{t("modelList.detail.evals.lede", { count: texts })}</Lede>
      <div className={s.scores}>
        {items.map((item) => {
          const value = scores[item];
          return (
            <div key={item} className={s.score}>
              <span>{t(`modelList.detail.evals.items.${item}`)}</span>
              <span className={s.bar}>
                <i style={{ "--w": (value ?? 0) / 100 } as Record<`--${string}`, number>} />
              </span>
              <b>{value === undefined ? "—" : Math.round(value)}</b>
            </div>
          );
        })}
        {scores.rank ? <p className={s.rank}>{t("modelList.detail.evals.rank", { rank: scores.rank })}</p> : null}
      </div>
    </>
  );
}

function Block({ title, rows }: { title: string; rows: readonly { key: string; label: string; on: boolean }[] }) {
  const { t } = useTranslation();
  return (
    <div className={s.block}>
      <h3>{title}</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.key} className={row.on ? s.on : undefined}>
            {row.on ? <Glyph name="check" /> : <i aria-hidden="true" />}
            <span>{row.on ? row.label : t("modelList.detail.abilities.no", { label: row.label })}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AbilitiesSection({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  return (
    <>
      <div className={s.blocks}>
        <Block
          title={t("modelList.detail.abilities.inputs")}
          rows={inputKinds.map((kind) => ({
            key: kind,
            label: t(`modelList.input.${kind}`),
            on: entry.inputs.includes(kind),
          }))}
        />
        <Block
          title={t("modelList.detail.abilities.outputs")}
          rows={outputKinds.map((kind) => ({
            key: kind,
            label: t(`modelList.output.${kind}`),
            on: entry.outputs.includes(kind),
          }))}
        />
        <Block
          title={t("modelList.detail.abilities.features")}
          rows={features.map((one) => ({
            key: one,
            label: t(`modelList.feature.${one}`),
            on: entry.features.includes(one),
          }))}
        />
      </div>
      <div className={s.params}>
        <h3>{t("modelList.detail.abilities.params")}</h3>
        {entry.params.length ? (
          <div>
            {entry.params.map((param) => (
              <code key={param} className={shared.code}>
                {param}
              </code>
            ))}
          </div>
        ) : (
          <p>{t("modelList.detail.abilities.noParams")}</p>
        )}
      </div>
    </>
  );
}
