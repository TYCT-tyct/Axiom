import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, DataTable } from "@axiom/boards/ds";
import { ActionButton, DataState, EmptyState, Text } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ModelMark } from "../parts";
import { listedModelsQuery, previewLimit, publicationsQuery } from "../queries";
import { Margin, type PreviewRow, Price, usePreview } from "./preview";
import { PriceDrawer } from "./price-drawer";
import { publicationKey } from "./publication-key";
import { PublishDialog } from "./publications";
import { Standings, standingOf } from "./standing";

type Publication = AdminSchemas["PricePublication"];

// The publications, the names of their models, and the preview of those models the rows take their cost and margin from.
function usePrices() {
  const publications = useQuery(publicationsQuery);
  const listed = useQuery(listedModelsQuery);
  const rows = publications.data?.data ?? [];
  const slugs = new Map((listed.data?.data ?? []).map((model) => [model.id, model.slug]));
  // The preview is of the models the publications are of, for the site's default audience: its cost and margin go to
  // the rows of everyone, and a row of a tier or an account has none of its own here.
  const models = [...new Set(rows.flatMap((row) => (row.model_id ? [row.model_id] : [])))].slice(0, previewLimit);
  const preview = usePreview(models.length > 0 ? { model_ids: models } : null);
  // A model has a row for each endpoint it runs on.
  const priced = new Map<string, PreviewRow[]>();
  for (const row of preview.data?.data ?? []) {
    priced.set(row.model_id, [...(priced.get(row.model_id) ?? []), row]);
  }
  return {
    publications,
    rows,
    slugOf: (row: Publication) => (row.model_id ? (slugs.get(row.model_id) ?? row.model_id) : "—"),
    previewOf: (row: Publication): readonly PreviewRow[] =>
      row.model_id && (!row.audience || row.audience.kind === "all") ? (priced.get(row.model_id) ?? []) : [],
  };
}

// PricesTab is every model's sale price next to the proposal for it (adPg_pricing in admin_pages_b.js): what it costs,
// what it sells for now, what the rules would sell it for, the margin that gives, and why a proposal could not be
// made. Only what the publication list and a preview of the same models say is shown. A price the rule asks below the
// floor can only be published at the floor, or be sent to the rules to change.
export function PricesTab({ selected, onRules }: { selected: string | undefined; onRules: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const manage = can(useSession(), "pricing.manage");
  const { publications, rows, slugOf, previewOf } = usePrices();
  const [publishing, setPublishing] = useState<string>();
  const open = (key: string | undefined, replace = false) =>
    void navigate({ to: "/pricing", search: { tab: undefined, price: key }, replace });
  const index = rows.findIndex((row) => publicationKey(row) === selected);
  const chosen = rows[index];
  const publish = rows.find((row) => publicationKey(row) === publishing);
  return (
    <>
      <DataState
        query={publications}
        isEmpty={(data) => data.data !== undefined && data.data.length === 0}
        empty={<EmptyState title={t("pricing.sale.empty")} />}
      >
        {(data) =>
          data.data ? (
            <AdminCard layout="table" foot={t("pricing.sale.unit")}>
              <PricesTable
                rows={data.data}
                slugOf={slugOf}
                previewOf={previewOf}
                manage={manage}
                onOpen={(row) => open(publicationKey(row))}
                onPublish={(row) => setPublishing(publicationKey(row))}
              />
            </AdminCard>
          ) : (
            <Text tone="faint">{t("pricing.publish.unavailable")}</Text>
          )
        }
      </DataState>
      {chosen ? (
        <PriceDrawer
          publication={chosen}
          slug={slugOf(chosen)}
          preview={previewOf(chosen)}
          manage={manage}
          index={index}
          count={rows.length}
          onStep={(by) => {
            const next = rows[index + by];
            if (next) open(publicationKey(next), true);
          }}
          onPublish={() => setPublishing(publicationKey(chosen))}
          onRules={() => {
            open(undefined);
            onRules();
          }}
          onClose={() => open(undefined)}
        />
      ) : null}
      {publish ? <PublishDialog live={publish} onClose={() => setPublishing(undefined)} /> : null}
    </>
  );
}

function PricesTable({
  rows,
  slugOf,
  previewOf,
  manage,
  onOpen,
  onPublish,
}: {
  rows: readonly Publication[];
  slugOf: (row: Publication) => string;
  previewOf: (row: Publication) => readonly PreviewRow[];
  manage: boolean;
  onOpen: (row: Publication) => void;
  onPublish: (row: Publication) => void;
}) {
  const { t } = useTranslation();
  return (
    <DataTable
      fixed
      label={t("pricing.publish.title")}
      rows={rows}
      rowKey={publicationKey}
      onOpen={onOpen}
      columns={[
        {
          key: "model",
          width: 260,
          header: t("pricing.publish.model"),
          cell: (row) => <ModelCell row={row} name={slugOf(row)} />,
        },
        {
          key: "cost",
          align: "end",
          from: "lg",
          width: 160,
          header: t("pricing.sale.cost"),
          cell: (row) => <OneOf rows={previewOf(row)}>{(found) => <Price compact schedule={found.cost} />}</OneOf>,
        },
        {
          key: "current",
          align: "end",
          from: "sm",
          width: 160,
          header: t("pricing.sale.current"),
          cell: (row) => <Price compact schedule={row.current_schedule} />,
        },
        { key: "new", width: 160, align: "end", header: t("pricing.sale.new"), cell: (row) => <NewPrice row={row} /> },
        {
          key: "margin",
          align: "end",
          from: "lg",
          width: 110,
          header: t("pricing.sale.margin"),
          cell: (row) => <OneOf rows={previewOf(row)}>{(found) => <Margin row={found} />}</OneOf>,
        },
        {
          key: "state",
          from: "lg",
          width: 170,
          header: t("pricing.publish.state"),
          cell: (row) => <Standings row={row} />,
        },
        {
          key: "act",
          from: "sm",
          width: 90,
          header: "",
          align: "end",
          cell: (row) => (manage ? <PublishButton row={row} onPublish={onPublish} /> : null),
        },
      ]}
    />
  );
}

// 发布 on a row whose price waits as it is, with something to publish.
function PublishButton({ row, onPublish }: { row: Publication; onPublish: (row: Publication) => void }) {
  const { t } = useTranslation();
  return standingOf(row) === "waiting" && row.candidate_id ? (
    <ActionButton size="sm" onClick={() => onPublish(row)}>
      {t("pricing.publish.short")}
    </ActionButton>
  ) : null;
}

// A cost or a margin is of one endpoint. A model that runs on several has one for each, which its drawer lists; here
// they are told apart from none.
function OneOf({ rows, children }: { rows: readonly PreviewRow[]; children: (row: PreviewRow) => ReactNode }) {
  const { t } = useTranslation();
  const [only] = rows;
  if (only === undefined) return "—";
  return rows.length === 1 ? children(only) : t("pricing.sale.byEndpoint", { count: rows.length });
}

// The price the proposal publishes, or that there is none to publish.
function NewPrice({ row }: { row: Publication }) {
  const { t } = useTranslation();
  return standingOf(row) === "current" ? (
    <Text as="span" tone="faint">
      {t("pricing.sale.unchanged")}
    </Text>
  ) : (
    <Price compact schedule={row.schedule} />
  );
}

// A model as the board draws it, and the audience when the price is not for everyone. The row opens its price.
function ModelCell({ row, name }: { row: Publication; name: string }) {
  const { t } = useTranslation();
  return (
    <ModelMark
      slug={name}
      tags={
        row.audience && row.audience.kind !== "all" ? (
          <Text as="span" size="sm" tone="faint">
            {t(`pricing.audience.${row.audience.kind}`)}
          </Text>
        ) : null
      }
    />
  );
}
