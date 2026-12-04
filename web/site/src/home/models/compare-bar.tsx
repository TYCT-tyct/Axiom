import { ActionButton, Glyph } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import s from "./compare-bar.module.css";
import { clearCompare, compareLimit, comparePath, toggleCompare } from "./compare-store";

// The bar that rises at the foot of the list while models are picked for comparing: the picked models (each with a ×),
// how many more fit, 清空 and 开始对比. The phone says only how many are picked.
export function CompareBar({
  picked,
  nameOf,
  phone,
}: {
  picked: readonly string[];
  nameOf: (id: string) => string;
  phone: boolean;
}) {
  const { t } = useTranslation();
  if (picked.length === 0) return null;
  const n = picked.length;
  const room =
    n < 2
      ? t("modelList.compare.needOne")
      : n < compareLimit
        ? t("modelList.compare.room", { count: compareLimit - n })
        : t("modelList.compare.full");
  return (
    <section className={s.bar} aria-label={t("modelList.compare.label")}>
      {phone ? (
        <span className={s.count}>{t("modelList.compare.picked", { count: n })}</span>
      ) : (
        <>
          <span className={s.label}>{t("modelList.compare.label")}</span>
          {picked.map((id) => (
            <button
              key={id}
              type="button"
              className={s.chip}
              aria-label={t("modelList.compare.remove", { name: nameOf(id) })}
              onClick={() => toggleCompare(id)}
            >
              <span>{nameOf(id)}</span>
              <Glyph name="close" />
            </button>
          ))}
          <span className={s.room}>{room}</span>
        </>
      )}
      <button type="button" className={s.clear} onClick={clearCompare}>
        {t("modelList.compare.clear")}
      </button>
      <ActionButton variant="pri" asChild>
        <a href={`${comparePath}?ids=${picked.join(",")}`}>{t("modelList.compare.go")}</a>
      </ActionButton>
    </section>
  );
}
