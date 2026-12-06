import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { can, useErrors, useSession } from "@axiom/app";
import { Dialog } from "@axiom/boards/ds";
import {
  ActionButton,
  boardMedia,
  Card,
  DataState,
  EmptyState,
  Field,
  LinkButton,
  LoadMore,
  Select,
  Sparkline,
  Stack,
  Table,
  Td,
  Text,
  useBoardMedia,
  useFormat,
} from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, type Problem, useSnapshot } from "../change";
import { paymentCurrencies } from "../credit-read";
import { exchangeHistoryQuery, exchangeRatesQuery } from "../finance-queries";
import { Code, Head, Time } from "../parts";
import { below, rateText, type Way, way } from "../pricing/rate-text";
import s from "./exchange-rates.module.css";

type Rate = AdminSchemas["ExchangeRate"];
type Input = Omit<AdminSchemas["ExchangeRateInput"], "reason">;
type Pair = Pick<Rate, "base" | "quote">;
type Panel = { kind: "add" } | { kind: "edit" | "history"; pair: Pair };

const samePair = (a: Pair, b: Pair) => a.base === b.base && a.quote === b.quote;
const kinds = ["initial", "adjustment", "correction"] as const;
const pairName = ({ base, quote }: Pair) => `${base} / ${quote}`;

const phone = boardMedia("(max-width: 599px)");

// Whether 添加汇率 sits in the page's head: a phone's head would push the tabs down, where the board has none, so there
// it follows the cards.
export function useAddInHead() {
  return !useBoardMedia(phone);
}

// ExchangeRates is the pricing page's tab of the rates costs in a foreign currency are turned into the site's with. The
// page's head holds 添加汇率 (adding), which opens the dialog until it closes (onAdded).
export default function ExchangeRates({
  adding = false,
  onAdded = () => undefined,
}: {
  adding?: boolean;
  onAdded?: () => void;
}) {
  const { t } = useTranslation();
  const manage = can(useSession(), "pricing.manage");
  const query = useQuery(exchangeRatesQuery);
  const addInHead = useAddInHead();
  const [chosen, setPanel] = useState<Panel>();
  const panel = chosen ?? (adding ? ({ kind: "add" } as const) : undefined);
  const close = () => {
    setPanel(undefined);
    onAdded();
  };
  const current = panel?.kind === "edit" ? query.data?.data.find((rate) => samePair(rate, panel.pair)) : undefined;
  return (
    <>
      <DataState
        query={query}
        isEmpty={(list) => list.data.length === 0}
        empty={<EmptyState title={t("exchangeRates.empty")} />}
      >
        {({ data }) => <Rates rows={data} manage={manage} open={setPanel} />}
      </DataState>
      {manage && query.isSuccess && !addInHead ? (
        <div>
          <ActionButton variant="pri" icon="plus" onClick={() => setPanel({ kind: "add" })}>
            {t("exchangeRates.add")}
          </ActionButton>
        </div>
      ) : null}
      {panel?.kind === "history" ? <History pair={panel.pair} onClose={close} /> : null}
      {panel?.kind === "add" ? <EditRate onClose={close} /> : null}
      {current ? <EditRate live={current} onClose={close} /> : null}
    </>
  );
}

// A card for each pair, as the board draws them (adPg_pricing's fx tab): the pair the way it reads, which version it is,
// who set it when and from where, the rate itself with the line of its last ten versions and their range, and 设置汇率,
// beside 历史 for every version with its reason.
function Rates({ rows, manage, open }: { rows: Rate[]; manage: boolean; open: (panel: Panel) => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <div className={s.cards}>
      {rows.map((row) => {
        const read = way(row);
        return (
          <Card
            key={row.id}
            title={`${read.from} → ${read.to}`}
            lede={t("exchangeRates.versionOf", {
              version: format.number(row.version),
              by: row.created_by,
              at: format.shortDateTime(new Date(row.created_at)),
              source: sourceName(t, row.source),
            })}
            actions={
              manage ? (
                <ActionButton size="sm" onClick={() => open({ kind: "edit", pair: row })}>
                  {t("exchangeRates.edit")}
                </ActionButton>
              ) : undefined
            }
          >
            <Recent rate={row} read={read} onHistory={() => open({ kind: "history", pair: row })} />
          </Card>
        );
      })}
    </div>
  );
}

const recentCount = 10;

// Recent is the rate in large figures beside the line of the pair's last ten versions, read the same way, and under
// them how many versions the line has, 历史 for every version with its reason, and their lowest and highest. The line
// and the range wait for the history, and say nothing when it could not be read.
function Recent({ rate, read, onHistory }: { rate: Rate; read: ReturnType<typeof way>; onHistory: () => void }) {
  const { t } = useTranslation();
  const history = useInfiniteQuery(exchangeHistoryQuery({ base: rate.base, quote: rate.quote }));
  const versions = (history.data?.pages[0]?.data ?? [])
    .slice(0, recentCount)
    .reverse()
    .map((row) => way({ ...row, base: rate.base, quote: rate.quote }))
    .map((one) => (one.from === read.from ? one : { ...one, numerator: one.denominator, denominator: one.numerator }));
  const low = versions.reduce<Way | undefined>((a, b) => (a && !below(b, a) ? a : b), undefined);
  const high = versions.reduce<Way | undefined>((a, b) => (a && !below(a, b) ? a : b), undefined);
  return (
    <>
      <div className={s.rate}>
        <b className={s.big}>{rateText(read.numerator, read.denominator)}</b>
        {versions.length > 0 ? (
          <Sparkline
            values={versions.map((one) => Number(one.numerator) / Number(one.denominator))}
            width={200}
            height={44}
          />
        ) : null}
      </div>
      <div className={s.range}>
        <span>
          {versions.length > 0 ? `${t("exchangeRates.recent", { count: versions.length })} · ` : null}
          <LinkButton onClick={onHistory}>{t("exchangeRates.history")}</LinkButton>
        </span>
        {low && high ? (
          <span>
            {t("exchangeRates.range", {
              low: rateText(low.numerator, low.denominator),
              high: rateText(high.numerator, high.denominator),
            })}
          </span>
        ) : null}
      </div>
    </>
  );
}

function sourceName(t: TFunction<"admin">, source: string) {
  return source === "manual" || source === "ecb" ? t(`exchangeRates.sources.${source}`) : source;
}

function RateValue({ rate }: { rate: Rate }) {
  const { t } = useTranslation();
  return <Code>{t("exchangeRates.rateValue", rate)}</Code>;
}

function History({ pair, onClose }: { pair: Pair; onClose: () => void }) {
  const { t } = useTranslation();
  const query = useInfiniteQuery(exchangeHistoryQuery({ base: pair.base, quote: pair.quote }));
  const rows = query.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <Dialog
      title={t("exchangeRates.historyTitle", { pair: pairName(pair) })}
      closeLabel={t("dialog.close", { ns: "common" })}
      onClose={onClose}
      primary={{ label: t("change.close"), onClick: onClose }}
    >
      <DataState
        query={query}
        isEmpty={() => rows.length === 0}
        empty={<EmptyState title={t("exchangeRates.emptyHistory")} />}
      >
        {() => <HistoryTable rows={rows} />}
      </DataState>
      <LoadMore list={query} />
    </Dialog>
  );
}

function HistoryTable({ rows }: { rows: Rate[] }) {
  const { t } = useTranslation();
  return (
    <Table label={t("exchangeRates.history")}>
      <Head cols={[[t("exchangeRates.version"), { main: true }], t("exchangeRates.rate"), t("exchangeRates.change")]} />
      <tbody>
        {rows.map((row) => {
          const kind = kinds.find((candidate) => candidate === row.kind);
          return (
            <tr key={row.id}>
              <Td main>
                <Text medium>{row.version}</Text>
                <Time at={row.created_at} />
              </Td>
              <Td>
                <RateValue rate={row} />
              </Td>
              <Td>
                <Text medium>{kind ? t(`exchangeRates.kinds.${kind}`) : row.kind}</Text>
                <Text size="sm" tone="faint">
                  {row.created_by}
                </Text>
                <Text breaks>{row.reason}</Text>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function validTerm(raw: string | undefined): raw is string {
  if (!raw || !/^\d{1,19}$/.test(raw)) return false;
  const term = BigInt(raw);
  return term > 0n && term <= 10n ** 18n;
}

function EditRate({ live, onClose }: { live?: Rate; onClose: () => void }) {
  const { t } = useTranslation();
  const [rate, reload] = useSnapshot(live);
  const label = t(rate ? "exchangeRates.edit" : "exchangeRates.add");
  return (
    <ChangeDialog
      operation={`exchange-rate:${rate ? pairName(rate) : "add"}`}
      title={label}
      action={t("exchangeRates.save")}
      intro={
        <p>
          {rate
            ? t("exchangeRates.editIntro", { pair: pairName(rate), version: rate.version })
            : t("exchangeRates.addIntro")}
        </p>
      }
      fields={(error) => <RateFields rate={rate} error={error} />}
      read={(values): Input | Problem => {
        const base = rate?.base ?? values.base;
        const quote = rate?.quote ?? values.quote;
        const numerator = values.numerator?.trim();
        const denominator = values.denominator?.trim();
        if (!base || !quote || base === quote || !validTerm(numerator) || !validTerm(denominator)) {
          return { problem: t("exchangeRates.invalid") };
        }
        const kind = !rate ? "initial" : values.kind === "correction" ? "correction" : "adjustment";
        return { base, quote, numerator, denominator, kind, expected_version: rate?.version ?? 0 };
      }}
      send={(body, { key, reason }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/pricing/exchange-rates", {
            params: { header: { "Idempotency-Key": key } },
            body: { ...body, reason },
          }),
        )
      }
      done={(next) => <RateValue rate={next} />}
      reload={rate ? reload : undefined}
      onClose={onClose}
    />
  );
}

const currencies = paymentCurrencies.map((value) => ({ value, label: value }));

function RateFields({ rate, error }: { rate?: Rate; error: unknown }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const options = [{ value: "", label: t("exchangeRates.chooseCurrency") }, ...currencies];
  return (
    <Stack>
      {!rate ? (
        <>
          <Select name="base" label={t("exchangeRates.base")} options={options} error={errors.field(error, "base")} />
          <Select
            name="quote"
            label={t("exchangeRates.quote")}
            options={options}
            error={errors.field(error, "quote")}
          />
        </>
      ) : null}
      <Field
        name="numerator"
        label={t("exchangeRates.numerator")}
        inputMode="numeric"
        maxLength={19}
        defaultValue={rate?.numerator}
        error={errors.field(error, "numerator")}
      />
      <Field
        name="denominator"
        label={t("exchangeRates.denominator")}
        inputMode="numeric"
        maxLength={19}
        defaultValue={rate?.denominator}
        error={errors.field(error, "denominator")}
      />
      {rate ? (
        <Select
          name="kind"
          label={t("exchangeRates.change")}
          hint={t("exchangeRates.kindHint")}
          defaultValue="adjustment"
          options={kinds.slice(1).map((value) => ({ value, label: t(`exchangeRates.kinds.${value}`) }))}
          error={errors.field(error, "kind")}
        />
      ) : null}
    </Stack>
  );
}
