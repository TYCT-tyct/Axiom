import type { Schemas } from "@axiom/api";
import { ActionButton, CopyButton, classes, DataState, EmptyState, Icon, placeholderText } from "@axiom/ui";
import { type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShellContext } from "../models-frame";
import { availabilityOf, type Catalog, type Entry, firstOf, type Price } from "./catalog";
import { toggleCompare, useCompare } from "./compare-store";
import { type Query, useCatalog, useLines, useModelStats } from "./data";
import { AbilitiesSection, EvalsSection } from "./detail-abilities";
import { ApiSection } from "./detail-api";
import { LinesSection } from "./detail-lines";
import { FaqSection, SimilarModels, VersionsSection } from "./detail-more";
import { PerfSection } from "./detail-perf";
import { PriceSection } from "./detail-price";
import { UptimeSection } from "./detail-uptime";
import { UsageSection } from "./detail-usage";
import { PageFoot } from "./feedback";
import { usdText, useModelFormat } from "./format";
import { useLayout } from "./layout";
import { loadingCatalog, Placeholder } from "./loading";
import { descriptionOf } from "./model-card";
import s from "./model-detail.module.css";
import { Badges, Mark } from "./parts";
import { backTarget, listPath } from "./paths";

// A model's page: the way back, the header with its actions, a row of key figures, then ten sections and the similar
// models. The computer has the contents on the left and a slim title bar once the header scrolls away; the tablet and
// the phone have the contents as a row of tabs that scrolls sideways.

export type DetailData = {
  entry: Entry;
  catalog: Catalog;
  stats: Query<Schemas["ModelDetailStats"] | undefined>;
  lines: Schemas["Line"][] | undefined;
  member: boolean;
  now: Date;
};

// The page's skeleton: its header, its key figures and its contents, with each section's title and a few lines where its
// body goes (the bodies read the model's own numbers, which are on their way); the first model of the placeholders
// stands for the model.
const loadingData: DetailData = {
  entry: loadingCatalog.entries[0] as Entry,
  catalog: loadingCatalog,
  stats: { status: "pending", data: undefined, error: null, errorUpdatedAt: 0, refetch: () => {} },
  lines: undefined,
  member: false,
  now: new Date(0),
};

export function ModelDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const { visitor, name } = useContext(ShellContext);
  const catalog = useCatalog(visitor);
  const stats = useModelStats(id);
  const lines = useLines();
  const [now] = useState(() => new Date());
  return (
    <div className={s.page}>
      <DataState
        query={catalog}
        page
        skeleton={
          <Placeholder>
            <Page data={loadingData} loading />
          </Placeholder>
        }
      >
        {(data) => {
          const entry = data.catalog.byId.get(id);
          if (!entry) {
            return (
              <EmptyState
                page
                title={t("modelList.detail.notFound")}
                action={
                  <ActionButton asChild>
                    <a href={listPath}>{t("modelList.detail.toList")}</a>
                  </ActionButton>
                }
              />
            );
          }
          return (
            <Page
              data={{
                entry,
                catalog: data.catalog,
                stats,
                lines: lines.data?.data,
                member: visitor.status === "member",
                now,
              }}
            />
          );
        }}
      </DataState>
      <PageFoot site={name} model={id} />
    </div>
  );
}

type Section = { key: string; title: string; body: ReactNode };

function useSections(data: DetailData): Section[] {
  const { t } = useTranslation();
  const { entry } = data;
  const all: (Section | false)[] = [
    { key: "lines", title: t("modelList.detail.section.lines"), body: <LinesSection data={data} /> },
    { key: "price", title: t("modelList.detail.section.price"), body: <PriceSection data={data} /> },
    { key: "perf", title: t("modelList.detail.section.perf"), body: <PerfSection entry={entry} /> },
    { key: "uptime", title: t("modelList.detail.section.uptime"), body: <UptimeSection data={data} /> },
    entry.type === "text" &&
      !entry.free && {
        key: "evals",
        title: t("modelList.detail.section.evals"),
        body: <EvalsSection data={data} />,
      },
    { key: "abilities", title: t("modelList.detail.section.abilities"), body: <AbilitiesSection entry={entry} /> },
    { key: "api", title: t("modelList.detail.section.api"), body: <ApiSection entry={entry} /> },
    { key: "usage", title: t("modelList.detail.section.usage"), body: <UsageSection data={data} /> },
    entry.older.length > 0 && {
      key: "versions",
      title: t("modelList.detail.section.versions"),
      body: <VersionsSection entry={entry} />,
    },
    { key: "faq", title: t("modelList.detail.section.faq"), body: <FaqSection entry={entry} /> },
  ];
  return all.filter((one): one is Section => one !== false);
}

const loadingLines = [44, 38, 30];

function Page({ data, loading = false }: { data: DetailData; loading?: boolean }) {
  const { entry } = data;
  const layout = useLayout();
  const all = useSections(data);
  const sections = loading
    ? all.map((one) => ({
        ...one,
        body: (
          <div className={s.loadingBody}>
            {loadingLines.map((length) => (
              <p key={length}>{placeholderText(length)}</p>
            ))}
          </div>
        ),
      }))
    : all;
  const head = useRef<HTMLElement>(null);
  const { current, go } = useSpy(sections.map((one) => one.key));
  const slim = useScrolledPast(head);
  const rail = layout === "desk";
  const body = (
    <div className={s.sections}>
      {sections.map((one) => (
        <section key={one.key} id={`s-${one.key}`} className={s.section} aria-labelledby={`h-${one.key}`}>
          <h2 id={`h-${one.key}`}>{one.title}</h2>
          {one.body}
        </section>
      ))}
      {loading ? null : <SimilarModels data={data} />}
    </div>
  );
  return (
    <div className={classes(s.detail, rail && s.desk)}>
      {rail && !loading ? <SlimBar entry={entry} shown={slim} member={data.member} /> : null}
      <BackLink />
      <Header entry={entry} now={data.now} member={data.member} headRef={head} />
      <Facts entry={entry} />
      {rail ? (
        <div className={s.columns}>
          <Contents sections={sections} current={current} onGo={go} rail />
          {body}
        </div>
      ) : (
        <>
          <Contents sections={sections} current={current} onGo={go} rail={false} />
          {body}
        </>
      )}
    </div>
  );
}

function BackLink() {
  const { t } = useTranslation();
  const [back] = useState(() => backTarget(window.location.search, document.referrer, window.location.origin));
  return (
    <a
      href={back.href}
      className={s.back}
      onClick={(event) => {
        // the page it came from is the one before in this tab: going back keeps its scroll and its state
        if (back.history && window.history.length > 1) {
          event.preventDefault();
          window.history.back();
        }
      }}
    >
      <Icon name="left" width="16" height="16" />
      <span>{t(`modelList.detail.back.${back.from}`)}</span>
    </a>
  );
}

function Actions({ entry, member, small = false }: { entry: Entry; member: boolean; small?: boolean }) {
  const { t } = useTranslation();
  const picked = useCompare().includes(entry.id);
  const size = small ? "sm" : "md";
  return (
    <div className={s.actions}>
      <ActionButton size={size} aria-pressed={picked} onClick={() => toggleCompare(entry.id)}>
        {t(picked ? "modelList.detail.compared" : "modelList.detail.compare")}
      </ActionButton>
      <ActionButton size={size} asChild>
        <a href="/docs">{t("modelList.detail.docs")}</a>
      </ActionButton>
      <ActionButton size={size} variant="pri" asChild>
        <a href="/console/keys">{t(member ? "modelList.detail.newKey" : "modelList.detail.getKey")}</a>
      </ActionButton>
    </div>
  );
}

function Header({
  entry,
  now,
  member,
  headRef,
}: {
  entry: Entry;
  now: Date;
  member: boolean;
  headRef: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const layout = useLayout();
  const list = (kinds: readonly string[], group: "input" | "output") =>
    kinds.map((kind) => t(`modelList.${group}.${kind}` as "modelList.input.text")).join("、");
  const description = descriptionOf(entry, format.lang);
  return (
    <>
      <header className={s.header} ref={headRef}>
        <Mark name={entry.maker} size="lg" />
        <div className={s.titles}>
          <h1>
            {entry.name}
            <Badges entry={entry} now={now} />
          </h1>
          <div className={s.id}>
            <code>{entry.id}</code>
            <CopyButton text={entry.id} label={t("modelList.copyId")} compact />
          </div>
          <p className={s.meta}>
            <span>{entry.maker}</span>
            {entry.released ? <span>{t("modelList.detail.released", { day: format.day(entry.released) })}</span> : null}
            <span>
              {t("modelList.detail.io", {
                inputs: list(entry.inputs, "input"),
                outputs: list(entry.outputs, "output"),
              })}
            </span>
            {entry.openWeights ? <span>{t("modelList.detail.open")}</span> : null}
          </p>
        </div>
        {layout === "phone" ? null : <Actions entry={entry} member={member} />}
      </header>
      {description ? <p className={s.description}>{description}</p> : null}
      {layout === "phone" ? <Actions entry={entry} member={member} /> : null}
    </>
  );
}

function useFacts(entry: Entry) {
  const { t } = useTranslation();
  const format = useModelFormat();
  const first = firstOf(entry.stats);
  const per = (unit: string | undefined) =>
    unit === "mtok" || !unit
      ? t("modelList.detail.fact.perMtok")
      : t("modelList.detail.fact.per", { unit: t(`modelList.unit.${unit}` as "modelList.unit.piece") });
  const amount = (price: Price | undefined) => (entry.free ? t("modelList.free") : usdText(price));
  const facts: [string, string, string][] = [];
  if (entry.input || entry.free)
    facts.push([t("modelList.detail.fact.input"), amount(entry.input), per(entry.input?.unit)]);
  if (entry.output || entry.free)
    facts.push([t("modelList.detail.fact.output"), amount(entry.output), per(entry.output?.unit)]);
  if (entry.type === "text")
    facts.push([t("modelList.detail.fact.cacheRead"), format.price(entry.cacheRead), per("mtok")]);
  if (entry.context)
    facts.push([t("modelList.detail.fact.context"), format.context(entry.context), t("modelList.detail.fact.token")]);
  if (entry.type === "text")
    facts.push([
      t("modelList.detail.fact.maxOutput"),
      format.context(entry.maxOutput),
      t("modelList.detail.fact.token"),
    ]);
  facts.push([
    t(first?.generated || entry.type !== "text" ? "modelList.detail.fact.generated" : "modelList.detail.fact.first"),
    format.seconds(first?.ms),
    t("modelList.detail.fact.median"),
  ]);
  facts.push([
    t("modelList.detail.fact.availability"),
    format.pct(availabilityOf(entry.stats?.availability), 2),
    t("modelList.detail.fact.last7"),
  ]);
  facts.push([
    t("modelList.detail.fact.week"),
    format.tokens(entry.stats?.tokens_week),
    t("modelList.detail.fact.token"),
  ]);
  return facts;
}

function Facts({ entry }: { entry: Entry }) {
  const facts = useFacts(entry);
  return (
    <dl className={s.facts} style={{ "--n": facts.length } as Record<`--${string}`, number>}>
      {facts.map(([name, value, note]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
          <dd className={s.note}>{note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Contents({
  sections,
  current,
  onGo,
  rail,
}: {
  sections: readonly Section[];
  current: string;
  onGo: (key: string) => void;
  rail: boolean;
}) {
  const { t } = useTranslation();
  return (
    <nav className={classes(s.contents, rail && s.rail)} aria-label={t("modelList.detail.contents")}>
      {sections.map((one) => (
        <a
          key={one.key}
          href={`#s-${one.key}`}
          className={classes(one.key === current && s.on)}
          aria-current={one.key === current ? "location" : undefined}
          onClick={(event) => {
            event.preventDefault();
            onGo(one.key);
          }}
        >
          {one.title}
        </a>
      ))}
    </nav>
  );
}

function SlimBar({ entry, shown, member }: { entry: Entry; shown: boolean; member: boolean }) {
  return (
    <div className={classes(s.slim, shown && s.shown)} aria-hidden={!shown} inert={!shown}>
      <Mark name={entry.maker} size="sm" />
      <b>{entry.name}</b>
      <code>{entry.id}</code>
      <span className={s.gap} />
      <Actions entry={entry} member={member} small />
    </div>
  );
}

// useScrolledPast says whether the header has scrolled up out of view, under the site's bar.
function useScrolledPast(target: RefObject<HTMLElement | null>) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const node = target.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([one]) => setPast(!!one && !one.isIntersecting && one.boundingClientRect.top < 0),
      { rootMargin: "-64px 0px 0px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [target]);
  return past;
}

function sectionInView(keys: readonly string[]) {
  const atFoot = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  if (atFoot) return keys.at(-1) ?? "";
  let found = keys[0] ?? "";
  for (const key of keys) {
    const top = document.getElementById(`s-${key}`)?.getBoundingClientRect().top;
    if (top !== undefined && top <= 160) found = key;
  }
  return found;
}

// useSpy follows the section being read: the last whose top has passed a line under the bars, the last of all at the
// foot of the page. Going to a section holds the choice while the page scrolls there.
function useSpy(keys: readonly string[]) {
  const [current, setCurrent] = useState(keys[0] ?? "");
  const held = useRef(0);
  const joined = keys.join(" ");
  useEffect(() => {
    const read = () => {
      if (Date.now() >= held.current) setCurrent(sectionInView(keys));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [joined]);
  const go = (key: string) => {
    held.current = Date.now() + 900;
    setCurrent(key);
    const node = document.getElementById(`s-${key}`);
    if (!node) return;
    window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY - 128, behavior: "smooth" });
    history.replaceState(history.state, "", `#s-${key}`);
  };
  return { current, go };
}
