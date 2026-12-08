import { type AdminSchemas, adminApi, unwrap } from "@axiom/api";
import { accountKey } from "@axiom/app";
import { DataState, EmptyState, Table, Td, Text, useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { percent } from "../models/catalog";
import { Price } from "../models/schedule-price";

import { Code, Head, State } from "../parts";

export { Price };

export type PreviewRequest = AdminSchemas["PricingPreviewRequest"];
export type PreviewRow = AdminSchemas["PricingPreviewRow"];
type Row = PreviewRow;

// A preview asks what models would sell for, and with what margin, under the stored rules, with a rule added or put in
// place of one for this preview only. It stores nothing, so it is asked as a query: the same request is the same answer
// until a change invalidates it.
export function usePreview(request: PreviewRequest | null) {
  return useQuery({
    queryKey: [accountKey, "preview", request],
    queryFn: ({ signal }) =>
      unwrap(adminApi.POST("/api/admin/v1/pricing/previews", { body: request as PreviewRequest, signal })),
    enabled: request !== null,
    staleTime: 0,
  });
}

const tones = {
  priced: "good",
  cost_unknown: "warn",
  below_floor: "warn",
  unpriced: "bad",
} as const satisfies Record<Row["status"], "good" | "warn" | "bad">;

// The lowest margin of the sale over the cost, as a percentage; a loss shows as one.
export function Margin({ row }: { row: Row }) {
  const { t } = useTranslation();
  const { decimal } = useFormat();
  if (row.margin_ratio === undefined) {
    return <>{"—"}</>;
  }
  const loss = row.margin_ratio.startsWith("-");
  return (
    <State tone={loss ? "bad" : "good"}>
      {t("pricing.preview.margin", { percent: decimal(percent(row.margin_ratio)) })}
    </State>
  );
}

function PreviewTable({ rows }: { rows: Row[] }) {
  const { t } = useTranslation();
  return (
    <Table label={t("pricing.preview.title")}>
      <Head
        cols={[
          [t("pricing.preview.model"), { main: true }],
          t("pricing.preview.status"),
          t("pricing.preview.sale"),
          t("pricing.preview.current"),
          t("pricing.preview.cost"),
          t("pricing.preview.marginTitle"),
        ]}
      />
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.model_id}/${row.endpoint_id ?? ""}`}>
            <Td main>
              <Text>
                <Code>{row.slug}</Code>
              </Text>
              {row.endpoint_id ? (
                <Text size="sm" tone="faint">
                  {row.endpoint_id.slice(0, 8)}
                </Text>
              ) : null}
            </Td>
            <Td>
              <State tone={tones[row.status]}>{t(`pricing.preview.state.${row.status}`)}</State>
            </Td>
            <Td>
              <Price schedule={row.sale} />
            </Td>
            <Td>
              {row.current_sale ? (
                <Price schedule={row.current_sale} />
              ) : (
                <Text as="span" tone="faint">
                  {t("pricing.publish.unavailable")}
                </Text>
              )}
            </Td>
            <Td>
              <Price schedule={row.cost} />
            </Td>
            <Td>
              <Margin row={row} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

// PreviewResult shows a preview's rows in the four states of a view of data.
export function PreviewResult({ request }: { request: PreviewRequest | null }) {
  const { t } = useTranslation();
  const preview = usePreview(request);
  if (request === null) {
    return <EmptyState compact title={t("pricing.preview.idle")} />;
  }
  return (
    <DataState
      query={preview}
      compact
      isEmpty={(data) => data.data.length === 0}
      empty={<EmptyState compact title={t("pricing.preview.none")} />}
    >
      {(data) => <PreviewTable rows={data.data} />}
    </DataState>
  );
}
