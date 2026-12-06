import type { AdminSchemas } from "@axiom/api";
import { LinkButton, Tooltip } from "@axiom/ui";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { Lines } from "../lines";
import type { Columns } from "../list-table";
import { Code } from "../parts";
import { ModelState } from "./parts";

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

// CatalogColumns are the columns of the models a page has read: each opens its drawer from its name, and the lines it runs
// on show at the end where the session may read the suppliers. The family and the billing units are columns only when
// some model has one.
export function catalogColumns({
  t,
  rows,
  authors,
  lines,
  onOpen,
}: {
  t: TFunction;
  rows: readonly Summary[];
  authors: ReadonlyMap<string, string>;
  lines: Lines;
  onOpen: (id: string) => void;
}): Columns<Summary> {
  const named = rows.some((row) => row.family !== undefined);
  const billed = rows.some((row) => row.billing_units?.length);
  return [
    {
      key: "slug",
      header: t("models.col.slug"),
      cell: (row) => (
        <LinkButton label={t("models.open", { slug: row.slug })} onClick={() => onOpen(row.id)}>
          <Code>{row.slug}</Code>
        </LinkButton>
      ),
    },
    { key: "author", header: t("models.col.author"), from: "lg", cell: (row) => authors.get(row.author) ?? row.author },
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
    { key: "status", header: t("models.col.status"), cell: (row) => <ModelState status={row.status} /> },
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
    { key: "basis", header: t("models.col.basis"), from: "lg", cell: (row) => t(`models.basis.${row.version_basis}`) },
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
