import { BoardSection, DiscoverRow, DiscoverTop, Pending } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { loadingBoard } from "../home/models/loading";
import { discover, type Model, priceOf, type Row } from "./data";
import { BoardFrame, type Catalog, loadCatalog, makerOf, modelHref, useBoardFormat, useLoad } from "./page";

// The 发现 page: starting points picked from the site's real usage and speed. The picks that need evaluation scores
// (最划算, 最强开源, 最强编程) say 待定 until scores have a source.
export function Discover() {
  const { t } = useTranslation();
  const query = useLoad(loadCatalog);
  return (
    <BoardFrame
      title={t("modelPages.discover.title")}
      lede={t("modelPages.discover.lede")}
      query={query}
      skeleton={<Picks data={loadingBoard} today={new Date(0)} />}
    >
      {(data) => <Picks data={data} today={new Date()} />}
    </BoardFrame>
  );
}

const pick = (model: Model, value: string) => ({
  key: model.id,
  mark: makerOf(model),
  name: model.name,
  value,
  href: modelHref(model.id, "discover"),
});

type Found = ReturnType<typeof discover>;

function Picks({ data, today }: { data: Catalog; today: Date }) {
  const found = discover(data.models, data.stats, today);
  return (
    <>
      <Top found={found} />
      <Rows found={found} />
    </>
  );
}

// The first token of a row, said after a figure: "首字 0.8 秒", or nothing measured.
function useFirstToken() {
  const { t } = useTranslation();
  const format = useBoardFormat();
  return (row: Row) =>
    row.stats.first_token_ms_p50 === undefined
      ? t("modelPages.missing")
      : t("modelPages.discover.firstToken", { value: format.seconds(row.stats.first_token_ms_p50) });
}

function Top({ found }: { found: Found }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const firstToken = useFirstToken();
  const lead = found.top[0];
  const fastest = found.fastest[0];
  const scores = { tag: t("modelPages.pending"), text: t("modelPages.discover.scorePending") };
  const heroLede = lead
    ? t("modelPages.discover.heroLede", {
        tokens: format.tokens(lead.value),
        share: lead.stats.share === undefined ? t("modelPages.missing") : format.share(lead.stats.share),
      })
    : "";
  return (
    <DiscoverTop
      title={lead ? t("modelPages.discover.hero", { name: lead.model.name }) : t("modelPages.discover.heroQuiet")}
      lede={heroLede}
      leaders={found.top.map((row) => ({
        ...pick(row.model, format.tokens(row.value)),
        ratio: row.value / (lead?.value || 1),
      }))}
      tiles={[
        { key: "value", label: t("modelPages.discover.value"), pending: scores },
        {
          key: "fast",
          label: t("modelPages.discover.fast"),
          pick: fastest && {
            ...pick(fastest.model, format.speed(fastest.stats.tokens_per_second_p50 ?? 0)),
            sub: firstToken(fastest),
          },
          pending: { tag: t("modelPages.pending"), text: t("modelPages.speed.empty") },
        },
        { key: "open", label: t("modelPages.discover.open"), pending: scores },
        { key: "coding", label: t("modelPages.discover.coding"), pending: scores },
      ]}
    />
  );
}

function Rows({ found }: { found: Found }) {
  const { t } = useTranslation();
  const format = useBoardFormat();
  const firstToken = useFirstToken();
  const price = (model: Model) => {
    const [input, output] = [priceOf(model, "input"), priceOf(model, "output")];
    return input === undefined || output === undefined
      ? t("modelPages.missing")
      : `${format.usd(input)} / ${format.usd(output)}`;
  };
  const speed = (row: Row) =>
    t("modelPages.discover.speedValue", {
      speed: format.speed(row.stats.tokens_per_second_p50 ?? 0),
      first: firstToken(row),
    });
  const rows = [
    { key: "fast", picks: found.fastest.map((row) => pick(row.model, speed(row))) },
    { key: "fresh", picks: found.fresh.map((model) => pick(model, model.released ? format.day(model.released) : "")) },
    { key: "alias", picks: found.alias.map((model) => pick(model, model.alias ?? "")) },
    { key: "free", picks: found.free.map((model) => pick(model, t("modelPages.free"))) },
    { key: "media", picks: found.media.map((model) => pick(model, price(model))) },
  ] as const;
  return (
    <>
      <BoardSection title={t("modelPages.discover.rows.value.title")} lede={t("modelPages.discover.rows.value.lede")}>
        <Pending tag={t("modelPages.pending")}>{t("modelPages.discover.valuePending")}</Pending>
      </BoardSection>
      {rows
        .filter((row) => row.picks.length)
        .map((row) => (
          <BoardSection
            key={row.key}
            title={t(`modelPages.discover.rows.${row.key}.title`)}
            lede={t(`modelPages.discover.rows.${row.key}.lede`)}
          >
            <DiscoverRow label={t(`modelPages.discover.rows.${row.key}.title`)} picks={row.picks.slice(0, 4)} />
          </BoardSection>
        ))}
    </>
  );
}
