import type { Schemas } from "@axiom/api";
import { classes, NavIcon, navGroups, navPath, parseMoney, shared, useFormat } from "@axiom/ui";
import type { TFunction } from "i18next";
import { type KeyboardEvent, useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { type FeedbackAsk, FeedbackForm } from "./feedback";
import { Overlay } from "./overlay";
import { subscribe } from "./public-models";
import { type SearchEntry, type SearchModel, searchResults } from "./search-results";
import s from "./site-search.module.css";

type Model = Schemas["PublicModel"];
type Format = ReturnType<typeof useFormat>;

// the doc entries by their key here, with the paths the console API lists them under (ListDocEntries)
const docPaths = {
  start: "/docs/quickstart",
  api: "/docs/api",
  billing: "/docs/routing-billing",
  faq: "/docs/faq",
} as const;
// the keys the panel's hints name, as the keyboard labels them in every language
const keys = { up: "↑", down: "↓", enter: "↵", esc: "esc" };
const perMillion = 1_000_000;

// A model's price as the search shows it: input / output per million tokens, or the one price of a model priced by
// the picture or the second. A site that keeps its prices to its members shows none.
function priceOf(model: Model, format: Format): string | undefined {
  const rates = model.pricing?.rates ?? [];
  const text = (item: string) => {
    const rate = rates.find((r) => r.item === item && r.headline);
    const amount = rate?.display_per === perMillion ? parseMoney(rate.display_amount ?? "") : null;
    return amount === null || !model.pricing ? undefined : format.money({ amount, currency: model.pricing.currency });
  };
  const prices = [text("input"), text("output")].filter(Boolean);
  if (prices.length) return prices.join(" / ");
  const first = rates.find((r) => r.headline);
  return first?.display_amount && model.pricing
    ? `${format.decimal(first.display_amount)} ${model.pricing.currency}`
    : undefined;
}

// usePublicModelList is the site's published models (public-models.ts), asked for only once active: the bar asks when
// its menus or the search first open, not with every page.
export function usePublicModelList(active: boolean): Model[] | undefined {
  const [models, setModels] = useState<Model[]>();
  useEffect(() => {
    if (!active) return;
    return subscribe((answer) => answer.status === "ready" && setModels(answer.models.data));
  }, [active]);
  return models;
}

// useSiteSearch is the search the website's bars open (topbar design 「搜索」): pressing the search box, or ⌘K (Ctrl+K)
// anywhere on the page, opens it, and the same again closes it. element is the panel and the feedback form it can
// open, for the page to place once.
export function useSiteSearch() {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<FeedbackAsk | null>(null);
  const toggle = useCallback(() => setOpen((was) => !was), []);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      toggle();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);
  const element = (
    <>
      <SearchPanel
        open={open}
        onClose={close}
        onAsk={(text) => {
          setOpen(false);
          setAsk({ kind: "model", text });
        }}
      />
      <FeedbackForm ask={ask} onClose={() => setAsk(null)} />
    </>
  );
  return { open, toggle, element };
}

function SearchPanel({ open, onClose, onAsk }: { open: boolean; onClose: () => void; onAsk: (text: string) => void }) {
  const { t } = useTranslation();
  return (
    <Overlay open={open} onClose={onClose} label={t("search.label")} look="search">
      <SearchBody onClose={onClose} onAsk={onAsk} />
    </Overlay>
  );
}

type Row = { key: string; href: string; kind: "model" | "page" | "doc"; label: string; note?: string; price?: string };

type Counts = Record<Row["kind"], number>;

function useRows(query: string): { rows: Row[]; counts: Counts } {
  const { t } = useTranslation();
  const format = useFormat();
  const models = usePublicModelList(true);
  const list: SearchModel[] = useMemo(
    () =>
      [...(models ?? [])]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => ({ id: m.id, name: m.name, author: m.author, price: priceOf(m, format) })),
    [models, format],
  );
  const pages: SearchEntry[] = [...navGroups.models, ...navGroups.rankings].map((key) => ({
    key,
    label: t(`siteNav.pages.${key}`, { ns: "common" }),
  }));
  const docs: SearchEntry[] = (Object.keys(docPaths) as (keyof typeof docPaths)[]).map((key) => ({
    key,
    label: t(`search.doc.${key}.title`),
    note: t(`search.doc.${key}.note`),
  }));
  const found = searchResults(query, list, pages, docs);
  const rows: Row[] = [
    ...found.models.map((m) => ({
      key: m.id,
      href: `/models/${m.id}`,
      kind: "model" as const,
      label: m.name,
      note: m.author,
      price: m.price,
    })),
    ...found.pages.map((p) => ({
      key: p.key,
      href: navPath[p.key as keyof typeof navPath],
      kind: "page" as const,
      label: p.label,
    })),
    ...found.docs.map((d) => ({
      key: d.key,
      href: docPaths[d.key as keyof typeof docPaths],
      kind: "doc" as const,
      label: d.label,
      note: d.note,
    })),
  ];
  return { rows, counts: { model: found.models.length, page: found.pages.length, doc: found.docs.length } };
}

// The row chosen: the arrows move round the rows, the pointer chooses the row under it, Enter or a press opens it.
function useChoice(rows: Row[], onClose: () => void) {
  const [at, setAt] = useState(0);
  const go = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    window.location.assign(row.href);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (by && rows.length) {
      event.preventDefault();
      setAt((at + by + rows.length) % rows.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(rows[at]);
    }
  };
  return { at, setAt, go, onKeyDown };
}

function SearchBody({ onClose, onAsk }: { onClose: () => void; onAsk: (text: string) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [query, setQuery] = useState("");
  const { rows, counts } = useRows(query);
  const { at, setAt, go, onKeyDown } = useChoice(rows, onClose);
  return (
    <>
      <label className={s.input}>
        <SearchIcon size={18} />
        <input
          // biome-ignore lint/a11y/noAutofocus: the panel opens to be typed into
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={rows.length ? `${id}-${at}` : undefined}
          aria-label={t("search.placeholder")}
          placeholder={t("search.placeholder")}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
        <CloseKeys onClose={onClose} />
      </label>
      <div className={s.list} id={`${id}-list`} role="listbox" aria-label={t("search.results")}>
        {rows.length ? (
          rows.map((row, i) => (
            <Result
              key={`${row.kind}:${row.key}`}
              id={`${id}-${i}`}
              row={row}
              head={headOf(counts, i, t)}
              selected={i === at}
              onPoint={() => setAt(i)}
              onPick={() => go(row)}
            />
          ))
        ) : (
          <NotFound query={query.trim()} onAsk={onAsk} />
        )}
      </div>
      <KeyHints />
    </>
  );
}

// The way to close at the input's end: Escape's hint on a wide screen, a button for the thumb on a phone.
function CloseKeys({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <kbd className={classes(shared.kbd, s.wide)}>{keys.esc}</kbd>
      <button type="button" className={s.close} aria-label={t("search.close")} onClick={onClose}>
        <CloseIcon />
      </button>
    </>
  );
}

// Nothing found: say so, and offer to tell us the model wanted, with the words typed.
function NotFound({ query, onAsk }: { query: string; onAsk: (text: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className={s.empty}>
      <p>{t("search.empty", { query })}</p>
      <button type="button" className={s.ask} onClick={() => onAsk(query)}>
        {t("search.ask")}
      </button>
    </div>
  );
}

// The last line's hints of the keys, which a phone leaves out.
function KeyHints() {
  const { t } = useTranslation();
  return (
    <div className={s.keys}>
      <span>
        <kbd className={shared.kbd}>{keys.up}</kbd>
        <kbd className={shared.kbd}>{keys.down}</kbd>
        {t("search.move")}
      </span>
      <span>
        <kbd className={shared.kbd}>{keys.enter}</kbd>
        {t("search.open")}
      </span>
      <span>
        <kbd className={shared.kbd}>{keys.esc}</kbd>
        {t("search.close")}
      </span>
    </div>
  );
}

// The heading above the first row of each group: the models' says what their prices are.
function headOf(counts: Counts, i: number, t: TFunction<"site">) {
  if (counts.model && i === 0) return { label: t("search.models"), note: t("search.priceUnit") };
  if (counts.page && i === counts.model) return { label: t("search.pages") };
  if (counts.doc && i === counts.model + counts.page) return { label: t("search.docs") };
  return undefined;
}

function Result({
  id,
  row,
  head,
  selected,
  onPoint,
  onPick,
}: {
  id: string;
  row: Row;
  head?: { label: string; note?: string };
  selected: boolean;
  onPoint: () => void;
  onPick: () => void;
}) {
  return (
    <>
      {head ? (
        <div className={s.head} role="presentation">
          {head.label}
          {head.note ? <span>{head.note}</span> : null}
        </div>
      ) : null}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the input's arrows and Enter choose a row; the pointer presses it */}
      {/* biome-ignore lint/a11y/useFocusableInteractive: focus stays in the input, which names the row it chose (aria-activedescendant) */}
      <div id={id} role="option" aria-selected={selected} className={s.row} onPointerMove={onPoint} onClick={onPick}>
        {row.kind === "model" ? (
          <i className={s.mark} aria-hidden="true">
            {row.note?.slice(0, 1).toUpperCase()}
          </i>
        ) : (
          <NavIcon page={row.kind === "doc" ? "docs" : (row.key as never)} />
        )}
        <span className={s.name}>
          <b>{row.label}</b>
          {row.note ? <em>{row.note}</em> : null}
        </span>
        {row.price ? <span className={s.price}>{row.price}</span> : null}
      </div>
    </>
  );
}

export function SearchIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="8.75" cy="8.75" r="5" />
      <path d="m12.5 12.5 4 4" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}
