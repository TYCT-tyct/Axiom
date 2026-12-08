import { type AdminSchemas, ApiError, adminApi, unwrapChange } from "@axiom/api";
import { can, useErrors, useSession } from "@axiom/app";
import { SettingRow } from "@axiom/boards/ds";
import {
  ActionButton,
  CheckField,
  Cluster,
  DataState,
  EmptyState,
  Field,
  Fieldset,
  Grid,
  Reminder,
  Select,
  Stack,
  Switch,
  Text,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, type Problem } from "./change";
import { Code, Facts } from "./parts";
import { searchSettingsQuery } from "./queries";
import { PageScope, SettingsCard } from "./setting-rows";

type Engine = AdminSchemas["SearchEngineInput"];
type ShownEngine = AdminSchemas["SearchEngine"];
type Settings = AdminSchemas["SearchSettings"];
type Context = { reason: string; key: string };

const optional = (text: string): string | undefined => (text.trim() === "" ? undefined : text.trim());

// enginesOf reads a node that has engines, or one built before them: the old response has url and has_key only, and
// the page must keep working against it while the deployments are rolled one at a time.
function enginesOf(view: Settings): ShownEngine[] {
  if (Array.isArray(view.engines)) return view.engines;
  if (!view.url) return [];
  return [
    {
      id: "00000000-0000-0000-0000-000000000000",
      name: "searxng",
      kind: "searxng",
      url: view.url,
      has_key: view.has_key ?? false,
      enabled: true,
      default: true,
      cost_per_search: "0",
      cost_per_extra_result: "0",
      markup: "0",
      price_per_search: "0",
      price_per_extra_result: "0",
      price_version: 1,
    },
  ];
}

// inputOf is an engine as the API takes it back: its key is left out, which keeps the saved one.
const inputOf = (engine: ShownEngine): Engine => ({
  id: engine.id,
  name: engine.name,
  kind: engine.kind,
  url: engine.url,
  enabled: engine.enabled,
  default: engine.default,
  cost_per_search: engine.cost_per_search,
  cost_per_extra_result: engine.cost_per_extra_result,
  markup: engine.markup,
});

// readEngine turns the dialog's fields into the engine. An empty name is a form not filled in; the server checks the rest.
function readEngine(values: Record<string, string>): Engine | Problem {
  const name = (values["name.0"] ?? "").trim();
  if (name === "") return { problem: "" };
  return {
    id: optional(values["id.0"] ?? ""),
    name,
    kind: (values["kind.0"] ?? "searxng") as Engine["kind"],
    url: optional(values["url.0"] ?? ""),
    key: optional(values["key.0"] ?? ""),
    enabled: values["enabled.0"] === "on",
    default: values["default.0"] === "on",
    cost_per_search: (values["cost.0"] ?? "0").trim(),
    cost_per_extra_result: (values["result.0"] ?? "0").trim(),
    markup: (values["markup.0"] ?? "0").trim(),
  };
}

// putEngines replaces the engine list, which is how every change to an engine is made.
const putEngines = (engines: Engine[], { reason, key }: Context) =>
  unwrapChange(
    adminApi.PUT("/api/admin/v1/settings/search", {
      params: { header: { "Idempotency-Key": key } },
      body: { engines, reason },
    }),
  );

// withEngine is the list with one engine put in place of the one of its id, or added; a default engine takes the mark
// from the others.
function withEngine(view: Settings, engine: Engine): Engine[] {
  const others = enginesOf(view)
    .filter((one) => one.id !== engine.id)
    .map((one) => ({ ...inputOf(one), default: engine.default ? false : one.default }));
  const at = enginesOf(view).findIndex((one) => one.id === engine.id);
  return at < 0 ? [...others, engine] : [...others.slice(0, at), engine, ...others.slice(at)];
}

type Open = { kind: "edit" | "test" | "toggle"; engine?: ShownEngine } | undefined;

// SearchSettings is the plugins page's 联网搜索 tab: the engines as rows of a card (adPg_plugins in the board), each with
// its switch, its test and its change, and 添加搜索引擎 in the page's head. Every change is the list replaced, in a dialog
// of its own with a reason, as the engines are records and not plain values.
export function SearchSettings() {
  const { t } = useTranslation();
  const query = useQuery(searchSettingsQuery);
  const [open, setOpen] = useState<Open>();
  // A node of an older release has no such settings: the rest of the admin still works, so a card stands in.
  if (query.error instanceof ApiError && query.error.status === 404) {
    return (
      <Facts
        title={t("settings.search.title")}
        rows={[[t("settings.search.unavailableLabel"), t("settings.search.unavailable")]]}
      />
    );
  }
  return (
    <DataState query={query}>
      {(view) => (
        <PageScope.Provider value="platform">
          <Engines view={view} choose={setOpen} />
          {open?.kind === "edit" ? (
            <EditDialog view={view} engine={open.engine} onClose={() => setOpen(undefined)} />
          ) : null}
          {open?.kind === "toggle" && open.engine ? (
            <ToggleDialog view={view} engine={open.engine} onClose={() => setOpen(undefined)} />
          ) : null}
          {open?.kind === "test" && open.engine ? (
            <TestDialog view={view} engine={open.engine} onClose={() => setOpen(undefined)} />
          ) : null}
        </PageScope.Provider>
      )}
    </DataState>
  );
}

function Engines({ view, choose }: { view: Settings; choose: (open: Open) => void }) {
  const { t } = useTranslation();
  const engines = enginesOf(view);
  const disabled = !can(useSession(), "sites.manage");
  if (engines.length === 0) {
    return (
      <EmptyState title={t("settings.search.emptyTitle")}>
        {t("settings.search.emptyBody")}
        {view.restart_required ? ` ${t("settings.search.restartBody")}` : null}
      </EmptyState>
    );
  }
  return (
    <SettingsCard scope="platform" title={t("settings.search.engines")}>
      {engines.map((engine) => (
        <EngineRow
          key={engine.id}
          engine={engine}
          choose={choose}
          disabled={disabled}
          legacy={!Array.isArray(view.engines)}
        />
      ))}
      {view.restart_required ? (
        <Text size="sm" tone="faint">
          {t("settings.search.restartBody")}
        </Text>
      ) : null}
    </SettingsCard>
  );
}

// timesOf is how many times the cost a user pays at a markup (a cost-plus ratio, internal/websearch scaleEnginePrices: the
// price is the cost times one plus it), in exact decimal text: 0.2 is 1.2.
function timesOf(markup: string) {
  const [whole = "0", fraction = ""] = markup.split(".");
  return fraction ? `${BigInt(whole) + 1n}.${fraction}` : String(BigInt(whole) + 1n);
}

// One engine: its name and address, what it costs, and its switch, test and change. A node of the single-backend contract
// has no switch to turn.
function EngineRow({
  engine,
  choose,
  disabled,
  legacy,
}: {
  engine: ShownEngine;
  choose: (open: Open) => void;
  disabled: boolean;
  legacy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <SettingRow
      title={
        <>
          {engine.name}
          {engine.default ? <Reminder kind="default" /> : null}
        </>
      }
      detail={<Code>{engine.url}</Code>}
      meta={[
        t("settings.search.metaCost", { cost: engine.cost_per_search }),
        Number(engine.cost_per_extra_result)
          ? t("settings.search.metaExtra", { extra: engine.cost_per_extra_result })
          : "",
        t("settings.search.metaTimes", { times: timesOf(engine.markup) }),
      ]
        .filter(Boolean)
        .join(t("settings.search.metaJoin"))}
    >
      <Switch
        // A switch keeps one name; whether it is on is its state (aria-checked), as the board names it.
        label={t("settings.search.enableNamed", { name: engine.name })}
        checked={engine.enabled}
        disabled={disabled || legacy}
        onChange={() => choose({ kind: "toggle", engine })}
      />
      <ActionButton size="sm" disabled={disabled} onClick={() => choose({ kind: "test", engine })}>
        {t("settings.search.testRow")}
      </ActionButton>
      <ActionButton size="sm" disabled={disabled} onClick={() => choose({ kind: "edit", engine })}>
        {t("settings.search.editRow")}
      </ActionButton>
    </SettingRow>
  );
}

// AddEngineButton is the page's 添加搜索引擎. A node of the single-backend contract has nothing to add to.
export function AddEngineButton() {
  const { t } = useTranslation();
  const query = useQuery(searchSettingsQuery);
  const [open, setOpen] = useState(false);
  const manage = can(useSession(), "sites.manage");
  if (!query.data || !Array.isArray(query.data.engines) || !manage) return null;
  return (
    <>
      <ActionButton variant="pri" icon="plus" onClick={() => setOpen(true)}>
        {t("settings.search.add")}
      </ActionButton>
      {open ? <EditDialog view={query.data} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// ToggleDialog switches an engine on or off. Turning the default off leaves requests that name no engine with none.
function ToggleDialog({ view, engine, onClose }: { view: Settings; engine: ShownEngine; onClose: () => void }) {
  const { t } = useTranslation();
  const listWith = (enabled: boolean) => withEngine(view, { ...inputOf(engine), enabled });
  return (
    <ChangeDialog
      operation={`search-engine-switch:${engine.id}`}
      title={t(engine.enabled ? "settings.search.disableNamed" : "settings.search.enableNamed", { name: engine.name })}
      action={t(engine.enabled ? "settings.search.disable" : "settings.search.enable")}
      warn={engine.enabled && engine.default ? t("settings.search.disableDefault") : undefined}
      read={() => listWith(!engine.enabled)}
      send={putEngines}
      done={() => <p>{t("settings.search.saved")}</p>}
      toast={() => t("settings.search.saved")}
      undo={(_, context) => putEngines(listWith(engine.enabled), context)}
      onClose={onClose}
    />
  );
}

function EditDialog({ view, engine, onClose }: { view: Settings; engine?: ShownEngine; onClose: () => void }) {
  const { t } = useTranslation();
  // An old node exposes only its single backend's URL and key. Do not show fields its contract cannot save: a
  // successful response would otherwise leave the extra engines, type, costs and switches unchanged.
  const legacy = !Array.isArray(view.engines);
  return (
    <ChangeDialog
      operation={engine ? `search-engine:${engine.id}` : "search-engine-add"}
      title={t(engine ? "settings.search.editEngine" : "settings.search.add")}
      intro={
        <>
          <p>{t("settings.search.intro")}</p>
          {legacy ? <p>{t("settings.search.legacyOnly")}</p> : null}
        </>
      }
      action={t(engine ? "settings.search.save" : "settings.search.add")}
      fields={(error) =>
        legacy ? (
          <LegacySearchFields view={view} error={error} />
        ) : (
          <SearchEngineFields engine={engine} index={0} error={error} />
        )
      }
      read={(values) => {
        if (legacy) return readLegacyEngine(values, view);
        const read = readEngine(values);
        return "problem" in read ? { problem: t("settings.search.invalidEngine") } : withEngine(view, read);
      }}
      send={(engines, { reason, key }) =>
        legacy
          ? unwrapChange(
              adminApi.PUT("/api/admin/v1/settings/search", {
                params: { header: { "Idempotency-Key": key } },
                body: { settings: { url: engines[0]?.url ?? "", key: engines[0]?.key }, reason },
              }),
            )
          : putEngines(engines, { reason, key })
      }
      done={(saved) => (
        <>
          <p>{t("settings.search.saved")}</p>
          {saved.restart_required === true ? <p>{t("settings.search.restartSaved")}</p> : null}
        </>
      )}
      onClose={onClose}
    />
  );
}

// readLegacyEngine is the old contract's one backend: URL and key only. The identity fields are hidden from the old
// form's fields but keep the response shape; the old node ignores them in its legacy PUT.
function readLegacyEngine(values: Record<string, string>, view: Settings): Engine[] {
  const saved = enginesOf(view)[0];
  return [
    {
      id: saved?.id,
      name: saved?.name ?? "searxng",
      kind: saved?.kind ?? "searxng",
      url: optional(values.url ?? ""),
      key: optional(values.key ?? ""),
      enabled: true,
      default: true,
      cost_per_search: saved?.cost_per_search ?? "0",
      cost_per_extra_result: saved?.cost_per_extra_result ?? "0",
      markup: saved?.markup ?? "0",
    },
  ];
}

function LegacySearchFields({ view, error }: { view: Settings; error: unknown }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const saved = enginesOf(view)[0];
  return (
    <Stack>
      <Field
        label={t("settings.search.url")}
        hint={t("settings.search.urlHint")}
        name="url"
        inputMode="url"
        autoComplete="off"
        defaultValue={saved?.url ?? ""}
        error={errors.field(error, "settings/url")}
      />
      <Field
        label={t("settings.search.key")}
        hint={t("settings.search.keyHint")}
        name="key"
        type="password"
        autoComplete="new-password"
        error={errors.field(error, "settings")}
      />
    </Stack>
  );
}

function SearchEngineFields({
  engine,
  index,
  error,
}: {
  engine: ShownEngine | undefined;
  index: number;
  error: unknown;
}) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <Fieldset legend={engine?.name || t("settings.search.newEngine")}>
      <Stack gap={12}>
        {engine ? <input type="hidden" name={`id.${index}`} value={engine.id} /> : null}
        <Grid columns={2} gap={12}>
          <Field
            label={t("settings.search.name")}
            hint={t("settings.search.nameHint")}
            name={`name.${index}`}
            autoComplete="off"
            defaultValue={engine?.name ?? ""}
            error={errors.field(error, "settings/engines")}
          />
          <Select label={t("settings.search.kind")} name={`kind.${index}`} defaultValue={engine?.kind ?? "searxng"}>
            <option value="searxng">{t("settings.search.searxng")}</option>
            <option value="firecrawl">{t("settings.search.firecrawl")}</option>
          </Select>
        </Grid>
        <Field
          label={t("settings.search.url")}
          hint={t("settings.search.urlHint")}
          name={`url.${index}`}
          inputMode="url"
          autoComplete="off"
          defaultValue={engine?.url ?? ""}
          error={errors.field(error, "settings/engines/url")}
        />
        <Field
          label={t("settings.search.key")}
          hint={t("settings.search.keyHint")}
          name={`key.${index}`}
          type="password"
          autoComplete="new-password"
          error={errors.field(error, "settings")}
        />
        <SearchEngineCosts engine={engine} index={index} />
        <SearchEngineSwitches engine={engine} index={index} />
      </Stack>
    </Fieldset>
  );
}

function SearchEngineCosts({ engine, index }: { engine: ShownEngine | undefined; index: number }) {
  const { t } = useTranslation();
  return (
    <>
      <Grid columns={3} gap={12}>
        <Field
          label={t("settings.search.cost")}
          name={`cost.${index}`}
          inputMode="decimal"
          defaultValue={engine?.cost_per_search ?? "0"}
        />
        <Field
          label={t("settings.search.resultCost")}
          name={`result.${index}`}
          inputMode="decimal"
          defaultValue={engine?.cost_per_extra_result ?? "0"}
        />
        <Field
          label={t("settings.search.markup")}
          hint={t("settings.search.markupHint")}
          name={`markup.${index}`}
          inputMode="decimal"
          defaultValue={engine?.markup ?? "0"}
        />
      </Grid>
      {engine ? (
        <Text size="sm" tone="muted">
          {t("settings.search.published", {
            search: engine.price_per_search,
            result: engine.price_per_extra_result,
          })}
        </Text>
      ) : null}
    </>
  );
}

function SearchEngineSwitches({ engine, index }: { engine: ShownEngine | undefined; index: number }) {
  const { t } = useTranslation();
  return (
    <Cluster gap={24}>
      <CheckField
        label={t("settings.search.enabled")}
        name={`enabled.${index}`}
        defaultChecked={engine?.enabled ?? true}
      />
      <CheckField
        label={t("settings.search.default")}
        name={`default.${index}`}
        defaultChecked={engine?.default ?? false}
      />
    </Cluster>
  );
}

function TestDialog({ view, engine, onClose }: { view: Settings; engine: ShownEngine; onClose: () => void }) {
  const { t } = useTranslation();
  const legacy = !Array.isArray(view.engines);
  return (
    <ChangeDialog
      operation="search-settings-test"
      title={t("settings.search.testTitle")}
      intro={<p>{t("settings.search.testIntro", { name: engine.name })}</p>}
      action={t("settings.search.send")}
      verdict
      fields={() => null}
      read={() => ({})}
      send={(_, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/settings/search/tests", {
            params: { header: { "Idempotency-Key": key } },
            body: legacy ? { reason } : { engine: inputOf(engine), reason },
          }),
        )
      }
      done={(result) => <p>{t(`settings.search.status.${result.status ?? "failed"}`)}</p>}
      onClose={onClose}
    />
  );
}
