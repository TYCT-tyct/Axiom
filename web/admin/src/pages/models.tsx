import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { ActionButton, Cluster } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLines } from "../lines";
import { ListTable, useMoreConditions } from "../list-table";
import { Authors, NewAuthorButton } from "../models/authors";
import { modelStatus, modelStatuses } from "../models/catalog";
import { catalogColumns } from "../models/catalog-table";
import { DraftDialog } from "../models/draft-dialog";
import { ModelDrawer } from "../models/drawer";
import { ImportDialog } from "../models/library-dialogs";
import { ChoiceFilter, FilterBar, NewButton, text } from "../parts";
import { authorsQuery, type ModelFilters, modelsQuery, publicationsQuery } from "../queries";
import { useAddressParam } from "../row-drawer";
import { TabbedPage, useTabs } from "../tabbed-page";

type Search = { status?: string; author?: string; q?: string; model?: string };
type Summary = AdminSchemas["ModelSummary"];

// The catalog and the authors of its models (adPg_models in admin_pages_a.js). A model opens in a drawer over the
// catalog, which the address names (`?model=`), so a link to a model is a link to the catalog with it open.
export default function Models() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/app/models" });
  const tab: "catalog" | "authors" = search.tab ?? "catalog";
  const tabs = useTabs(
    "/models",
    [
      { key: "catalog", label: t("models.tabs.catalog") },
      { key: "authors", label: t("models.tabs.authors") },
    ],
    tab,
  );
  const manage = can(useSession(), "catalog.manage");
  return (
    <TabbedPage
      title={t("nav.models")}
      label={t("models.tabs.label")}
      tabs={tabs}
      actions={
        tab === "catalog" && manage ? (
          <Cluster>
            <ImportButton />
            <NewButton permission="catalog.manage" label={t("models.draft.open")}>
              {(close) => <DraftDialog onClose={close} />}
            </NewButton>
          </Cluster>
        ) : tab === "authors" ? (
          <NewAuthorButton />
        ) : undefined
      }
    >
      {tab === "authors" ? <Authors /> : <Catalog search={search} />}
    </TabbedPage>
  );
}

function ImportButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton onClick={() => setOpen(true)}>{t("models.import.open")}</ActionButton>
      {open ? <ImportDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

type Status = "all" | AdminSchemas["ModelStatus"];
const statuses = ["all", ...modelStatuses] as const satisfies readonly Status[];

function useCatalogSales() {
  const pricing = can(useSession(), "pricing.view");
  const publications = useQuery({ ...publicationsQuery, enabled: pricing });
  return pricing
    ? new Map(
        publications.data?.data
          ?.filter((row) => row.audience?.kind === "all")
          .map((row) => [row.model_id, row.current_schedule]),
      )
    : undefined;
}

// The catalog the server narrows: by the start of the slug (the box), by status (the segment) and by author (behind 更多条件).
// They live in the address, so a link keeps them, and a model's own address opens its drawer over the list.
function Catalog({ search }: { search: Search }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { address: slug_prefix, text, setText } = useAddressParam("q");
  const filters: ModelFilters = { status: modelStatus(search.status), author: search.author, slug_prefix };
  const models = useInfiniteQuery(modelsQuery(filters));
  const authors = useQuery(authorsQuery);
  const lines = useLines();
  const sales = useCatalogSales();
  const rows = models.data?.pages.flatMap((page) => page.data) ?? [];
  const names = new Map((authors.data?.data ?? []).map((author) => [author.slug, author.name]));
  const selected = (id: string | undefined, replace = false) =>
    void navigate({ to: "/models", search: { ...search, model: id }, replace });
  const index = rows.findIndex((row) => row.id === search.model);
  const more = useMoreConditions(t("models.more"), <Filter search={search} />, Boolean(search.author));
  return (
    <>
      <ListTable<Summary, Status>
        label={t("nav.models")}
        unit={t("models.rowsUnit")}
        search={{ label: t("models.search"), value: text, onChange: setText }}
        filter={{
          label: t("models.col.status"),
          value: filters.status ?? "all",
          options: statuses.map((value) => ({
            value,
            label: value === "all" ? t("models.anyStatus") : t(`models.state.${value}`),
          })),
          onChange: (value) =>
            void navigate({
              to: "/models",
              search: { ...search, status: value === "all" ? undefined : value, model: undefined },
              replace: true,
            }),
        }}
        query={models}
        rows={rows}
        loaded={rows.length}
        columns={catalogColumns({ t, rows, authors: names, lines, sales })}
        rowKey={(row) => row.id}
        onOpen={(row) => selected(row.id)}
        selected={search.model}
        dim={(row) => row.status !== "listed"}
        narrowed={Object.values(filters).some(Boolean)}
        empty={{ title: t("models.empty.title"), body: t("models.empty.body") }}
        {...more}
      />
      {search.model ? (
        <ModelDrawer
          id={search.model}
          index={index}
          count={rows.length}
          slug={rows[index]?.slug}
          authors={names}
          lines={lines}
          onStep={(by) => selected(rows[index + by]?.id, true)}
          onClose={() => selected(undefined)}
        />
      ) : null}
    </>
  );
}

// The author, which the server filters on, as the one condition folded behind 更多条件.
function Filter({ search }: { search: Search }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const authors = useQuery(authorsQuery);
  return (
    <FilterBar
      values={{ author: search.author }}
      onApply={(values) =>
        navigate({ to: "/models", search: { ...search, author: text(values.author), model: undefined } })
      }
    >
      <ChoiceFilter
        label={t("models.col.author")}
        name="author"
        value={search.author}
        any={t("models.anyAuthor")}
        options={(authors.data?.data ?? []).map((author) => ({ value: author.slug, label: author.name }))}
      />
    </FilterBar>
  );
}
