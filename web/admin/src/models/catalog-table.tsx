import type { AdminSchemas } from "@axiom/api";
import { modelAbilities, Tag, Tooltip, useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { Lines } from "../lines";
import type { Columns } from "../list-table";
import { Price } from "../models/schedule-price";
import { Code, ModelMark } from "../parts";
import { modelQuery } from "../queries";

type Summary = AdminSchemas["ModelSummary"];

// The lines a model is on, as the catalog shows them: how many are in use, and how many it has when some are stopped.
// An endpoint is in use when it is enabled and its line can take a request.
function lineCounts(lines: Lines, modelId: string) {
  const endpoints = lines.endpointsOf(modelId);
  return {
    inUse: endpoints.filter(({ endpoint, line }) => endpoint.enabled && line?.usable).length,
    all: endpoints.length,
    names: endpoints.map(({ endpoint, line }) => ({ name: line?.name ?? endpoint.group_id, on: endpoint.enabled })),
  };
}

function ModelLines({ lines, modelId }: { lines: Lines; modelId: string }) {
  const { t } = useTranslation();
  if (!lines.ready) {
    return null;
  }
  const { inUse, all, names } = lineCounts(lines, modelId);
  if (all === 0) {
    return <span>{t("models.lines.none")}</span>;
  }
  const list = names.map(({ name, on }) => `${name}${on ? "" : t("models.lines.stopped")}`).join(", ");
  return (
    <>
      <Tooltip text={list}>{t("models.lines.inUse", { count: inUse })}</Tooltip>
      {all > inUse ? <span>{` ${t("models.lines.total", { count: all })}`}</span> : null}
    </>
  );
}

function SpecCell({ id, field }: { id: string; field: "context_length" | "abilities" }) {
  const { data } = useQuery(modelQuery(id));
  const { number } = useFormat();
  const { t } = useTranslation("common");
  const value = data?.spec[field];
  if (field === "context_length") return typeof value === "number" ? number(value) : "—";
  if (!Array.isArray(value)) return "—";
  return (
    modelAbilities
      .filter((ability) => value.includes(ability))
      .map((ability) => t(`publicModels.abilityNames.${ability}`))
      .join(", ") || "—"
  );
}

type Sales = ReadonlyMap<string | undefined, AdminSchemas["PriceSchedule"] | undefined> | undefined;

function specColumns(t: TFunction, sales: Sales): Columns<Summary> {
  return [
    {
      key: "context",
      header: t("models.col.context"),
      from: "sm",
      align: "end",
      cell: (row) => <SpecCell id={row.id} field="context_length" />,
    },
    {
      key: "abilities",
      header: t("models.col.abilities"),
      from: "lg",
      cell: (row) => <SpecCell id={row.id} field="abilities" />,
    },
    ...(sales
      ? [
          {
            key: "sale",
            header: t("models.col.sale"),
            align: "end" as const,
            cell: (row: Summary) => <Price compact schedule={sales.get(row.id)} />,
          },
        ]
      : []),
  ];
}

// CatalogColumns are the columns of the models a page has read, as the board's (adPg_models): the model, tagged when it
// is not on sale, its author, where its reference price comes from and, where the session may read the suppliers, the
// lines it runs on. The family and the billing units are columns only when some model has one. The row opens the
// model's drawer, which says how its version is kept.
export function catalogColumns({
  t,
  rows,
  authors,
  sales,
  lines,
}: {
  t: TFunction;
  rows: readonly Summary[];
  sales: Sales;
  authors: ReadonlyMap<string, string>;
  lines: Lines;
}): Columns<Summary> {
  const named = rows.some((row) => row.family !== undefined);
  const billed = rows.some((row) => row.billing_units?.length);
  return [
    {
      key: "slug",
      header: t("models.col.slug"),
      cell: (row) => (
        <ModelMark
          slug={row.slug}
          tags={row.status === "listed" ? null : <Tag>{t(`models.state.${row.status}`)}</Tag>}
        />
      ),
    },
    { key: "author", header: t("models.col.author"), from: "lg", cell: (row) => authors.get(row.author) ?? row.author },
    ...specColumns(t, sales),
    ...(named
      ? [
          {
            key: "family",
            from: "lg" as const,
            header: t("models.col.family"),
            cell: (row: Summary) => (row.family ? <Code>{row.family}</Code> : "—"),
          },
        ]
      : []),
    ...(billed
      ? [
          {
            key: "units",
            from: "lg" as const,
            header: t("models.col.units"),
            muted: true,
            cell: (row: Summary) => row.billing_units?.map((unit) => t(`models.unit.${unit}`)).join(", ") || "—",
          },
        ]
      : []),
    {
      key: "source",
      header: t("models.col.source"),
      from: "sm",
      cell: (row) => t(`models.source.${row.price_source}`),
    },
    ...(lines.allowed
      ? [
          {
            key: "lines",
            from: "sm" as const,
            header: t("models.col.lines"),
            cell: (row: Summary) => <ModelLines lines={lines} modelId={row.id} />,
          },
        ]
      : []),
  ];
}
