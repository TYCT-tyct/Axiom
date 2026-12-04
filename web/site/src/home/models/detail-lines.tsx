import type { Schemas } from "@axiom/api";
import { classes, shared } from "@axiom/ui";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { type Cell, daysBack, strip, stripRatio } from "./days";
import s from "./detail-lines.module.css";
import { useModelFormat } from "./format";
import { useLayout } from "./layout";
import type { DetailData } from "./model-detail";
import { Fine, Lede, Mark, Rows } from "./parts";

// 线路: the lines the model is served on and how each is doing. Every line charges the model's one price, so the price is
// said once above and no row repeats it; no line is marked as going first and there is no switch for the order.

type LineRow = {
  key: string;
  name: string;
  where: string;
  first?: number;
  tps?: number;
  cells: Cell[];
  availability?: number;
  share?: number;
};

function usePolicy() {
  const { t } = useTranslation();
  return (line: Schemas["Line"] | undefined) => {
    const trains = line?.trains_on_requests ?? "unknown";
    const words = [
      t(
        trains === "no"
          ? "modelList.detail.lines.trainsNo"
          : trains === "yes"
            ? "modelList.detail.lines.trainsYes"
            : "modelList.detail.lines.trainsUnknown",
      ),
    ];
    if (line?.retention_days !== undefined) {
      words.push(
        line.retention_days === 0
          ? t("modelList.detail.lines.keepsNone")
          : t("modelList.detail.lines.keeps", { count: line.retention_days }),
      );
    }
    return words.join("，");
  };
}

function useRows(data: DetailData): LineRow[] {
  const policy = usePolicy();
  const stats = data.stats.data;
  const days = stats ? daysBack(stats.through, 7) : [];
  return data.entry.lines.map((key) => {
    const line = data.lines?.find((one) => one.id === key);
    const own = stats?.lines.find((one) => one.line === key);
    const rows = stats?.availability ?? [];
    return {
      key,
      name: line?.name ?? key,
      where: [line?.region, policy(line)].filter(Boolean).join("　"),
      first: own?.first_token_ms_p50 ?? own?.generation_ms_p50,
      tps: own?.tokens_per_second_p50,
      cells: stats ? strip(rows, days, key) : [],
      availability: stats ? stripRatio(rows, days, key) : undefined,
      share: own?.share_24h,
    };
  });
}

function DayCells({ cells }: { cells: readonly Cell[] }) {
  return (
    <span className={s.cells} aria-hidden="true">
      {cells.map((cell, at) => (
        <i key={cell?.day ?? String(at)} className={classes(!cell && s.none, cell && cell.failed > 0 && s.failed)} />
      ))}
    </span>
  );
}

function Share({ share }: { share?: number }) {
  const format = useModelFormat();
  return (
    <span className={s.share}>
      <span className={s.bar}>
        <i style={{ "--w": share ?? 0 } as CSSProperties} />
      </span>
      <span className={s.figure}>{format.pct(share, 0)}</span>
    </span>
  );
}

function Name({ row }: { row: LineRow }) {
  return (
    <div className={s.name}>
      <Mark name={row.name} size="sm" />
      <div>
        <b className={shared.strong14}>{row.name}</b>
        <span className={shared.sub}>{row.where}</span>
      </div>
    </div>
  );
}

// The columns of the lines table: the name, the first token (or generation), tokens a second for text, availability with
// its 7 days, and the traffic share.
function useColumns(text: boolean) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const head = [
    t("modelList.detail.lines.line"),
    t(text ? "modelList.detail.lines.first" : "modelList.detail.lines.generated"),
    ...(text ? [t("modelList.detail.lines.tps")] : []),
    t("modelList.detail.lines.availability"),
    t("modelList.detail.lines.share"),
  ];
  const cells = (row: LineRow): ReactNode[] => [
    <Name key="name" row={row} />,
    format.seconds(row.first),
    ...(text ? [row.tps === undefined ? "—" : String(Math.round(row.tps))] : []),
    <span key="availability" className={s.availability}>
      {format.pct(row.availability, 2)}
      <DayCells cells={row.cells} />
    </span>,
    <Share key="share" share={row.share} />,
  ];
  return { head, cells };
}

// The phone's form: a card a line, its figures in two rows.
function LineCards({ rows, text }: { rows: readonly LineRow[]; text: boolean }) {
  const { head, cells } = useColumns(text);
  return (
    <div className={s.cards}>
      {rows.map((row) => (
        <div key={row.key} className={s.card}>
          <Name row={row} />
          <dl>
            {cells(row)
              .slice(1)
              .map((cell, at) => (
                <div key={String(head[at + 1])} className={classes(!text && at === 2 && s.wide)}>
                  <dt>{head[at + 1]}</dt>
                  <dd>{cell}</dd>
                </div>
              ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function LinesSection({ data }: { data: DetailData }) {
  const { t } = useTranslation();
  const layout = useLayout();
  const rows = useRows(data);
  const text = data.entry.type === "text";
  const { head, cells } = useColumns(text);
  if (rows.length === 0) return <Lede>{t("modelList.detail.lines.none")}</Lede>;
  return (
    <>
      <Lede>
        {rows.length > 1 ? t("modelList.detail.lines.many", { count: rows.length }) : t("modelList.detail.lines.one")}
      </Lede>
      {layout === "phone" ? (
        <LineCards rows={rows} text={text} />
      ) : (
        <Rows
          cols={
            text
              ? "minmax(0,2fr) minmax(0,.7fr) minmax(0,.8fr) minmax(0,1.2fr) minmax(0,1.2fr)"
              : "minmax(0,2fr) minmax(0,.8fr) minmax(0,1.2fr) minmax(0,1.2fr)"
          }
          head={head}
          right={text ? [1, 2, 3, 4] : [1, 2, 3]}
          rows={rows.map((row) => ({ key: row.key, cells: cells(row) }))}
        />
      )}
      <Fine>{t("modelList.detail.lines.note")}</Fine>
    </>
  );
}
