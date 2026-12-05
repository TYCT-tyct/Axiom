import { type AdminSchemas, ApiError, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import {
  ActionButton,
  Cluster,
  DataState,
  Dialog,
  Field,
  RowList,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextArea,
} from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAllSuppliers } from "../all-suppliers";
import { ChangeDialog, isProblem, type Problem } from "../change";
import { ConnectDialog } from "./connect";
import { checkText } from "./credential-dialogs";
import { EgressSelect } from "./egress";
import { Checks, LimitFields, readLimits } from "./key-fields";
import { supplierTypesQuery } from "./queries";
import { AccountLink } from "./relay-groups";
import { choosableFamilies, formLabel, formOf, readFields, type SupplierType } from "./supplier-types";
import { TypeFields } from "./type-fields";
import { ChosenType, TypePicker } from "./type-picker";
import { modeOf } from "./upstream";
import { readConnection, type Way, wayOf, ways } from "./wizard-input";

type Check = AdminSchemas["CredentialCheck"];
type T = TFunction<"admin">;

const origin = /^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$/;

// What a way of adding ends in: what each key or region came to, and the supplier, when one was stored.
type Added = { checks: Check[]; supplierId?: string };

// 添加上游账号 (adA_upkNew): a dialog of steps. First the way in, as three cards; then a relay is connected in three
// steps (connect.tsx), and a custom API or a cloud account takes the fields its type's descriptor asks for, a cloud
// account after its vendor is picked from the registry. Every key and region is checked before it is kept, and what each
// came to is listed with the way to the new account. Each step after the first says where it is and has its way back.
export default function AddUpstream({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const types = useQuery(supplierTypesQuery);
  const [way, setWay] = useState<Way>();
  const [picked, setPicked] = useState<SupplierType>();
  const [made, setMade] = useState<string>();
  const close = () => {
    onClose();
    if (made) void navigate({ to: "/suppliers/$supplierId", params: { supplierId: made } });
  };
  const ofWay = (types.data?.data ?? []).filter((type) => way !== undefined && wayOf(type) === way);
  // A custom API with one type to be has no type to pick.
  const type = picked ?? (way === "custom" && ofWay.length === 1 ? ofWay[0] : undefined);
  const total = way === "relay" ? 4 : way === "cloud" ? 3 : 2;
  const line = (at: number, back: () => void) => <StepLine at={at} total={total} onBack={back} />;
  if (!way) {
    return (
      <Dialog title={t("upstream.add")} onClose={onClose}>
        <Stack>
          <Text size="sm" tone="faint">
            {t("upstream.wizard.first")}
          </Text>
          <WayCards onPick={setWay} />
          <Cluster justify="end">
            <ActionButton onClick={onClose}>{t("cancel", { ns: "common" })}</ActionButton>
          </Cluster>
        </Stack>
      </Dialog>
    );
  }
  const toCards = () => {
    setPicked(undefined);
    setWay(undefined);
  };
  if (way === "relay") return <ConnectDialog step={(at) => line(at + 1, toCards)} onClose={onClose} />;
  if (!type) {
    return (
      <Dialog title={t("upstream.add")} onClose={onClose}>
        <Stack>
          {line(2, toCards)}
          <DataState query={types} compact>
            {() => <TypePicker types={ofWay} onPick={setPicked} />}
          </DataState>
        </Stack>
      </Dialog>
    );
  }
  const back = way === "cloud" ? () => setPicked(undefined) : toCards;
  const header = (
    <>
      {line(way === "cloud" ? 3 : 2, back)}
      <ChosenType type={type} />
    </>
  );
  return <TypedDialog key={type.kind} type={type} header={header} onMade={setMade} onClose={close} />;
}

// The step a later step of the dialog is at, of how many, with 上一步.
function StepLine({ at, total, onBack }: { at: number; total: number | string; onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <Cluster justify="between">
      <Text size="sm" tone="faint">
        {t("upstream.wizard.step", { at, total })}
      </Text>
      <ActionButton size="sm" variant="gho" onClick={onBack}>
        {t("upstream.wizard.back")}
      </ActionButton>
    </Cluster>
  );
}

// The first step's three cards: 中转站, 自定义接口, 云厂商, each with what it is for.
function WayCards({ onPick }: { onPick: (way: Way) => void }) {
  const { t } = useTranslation();
  return (
    <RowList
      label={t("upstream.wizard.ways")}
      items={ways.map((way) => ({
        key: way,
        title: t(`upstream.wizard.way.${way}.title`),
        sub: t(`upstream.wizard.way.${way}.body`),
        link: <button type="button" onClick={() => onPick(way)} />,
      }))}
    />
  );
}

function Result({ added }: { added: Added }) {
  const { t } = useTranslation();
  const passed = added.checks.filter((check) => check.outcome === "passed").length;
  return (
    <>
      <Text medium>{passed > 0 ? t("upstream.addDialog.added", { count: passed }) : t("upstream.addDialog.none")}</Text>
      <Checks checks={added.checks} />
      <Text tone="muted">{passed > 0 ? t("upstream.wizard.checking") : t("upstream.addDialog.noneBody")}</Text>
      {added.supplierId && passed > 0 ? (
        <Cluster>
          <AccountLink supplierId={added.supplierId} />
          <AccountLink supplierId={added.supplierId} tab="models" />
        </Cluster>
      ) : null}
    </>
  );
}

// What the person chose outside the fields' values: the supplier to add keys to ("" for a new one), the price entry
// and the credential's form.
type Choice = { to: string; entry: string; form: string };

type Typed =
  | { to: string; body: Omit<AdminSchemas["SupplierKeysAdd"], "reason"> }
  | { to: null; body: Omit<AdminSchemas["TypedSupplierCreate"], "reason"> };

// A direct API or a cloud platform of the type chosen, drawn from its descriptor (suppliers-direct.md「后台的「添加上游
// 账号」」). A direct API's keys may go to a supplier of the type connected already, with the type's settings.
function TypedDialog({
  type,
  header,
  onMade,
  onClose,
}: {
  type: SupplierType;
  header: ReactNode;
  onMade: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const direct = type.mode === "direct";
  const accounts = useAllSuppliers(direct);
  const connected = accounts.suppliers.filter((s) => modeOf(s) === "direct" && s.kind === type.kind);
  const [choice, setChoice] = useState<Choice>({
    to: "",
    entry: type.entries[0]?.id ?? "",
    form: type.forms[0]?.name ?? "",
  });
  const choose = (next: Partial<Choice>) => setChoice((was) => ({ ...was, ...next }));
  const custom = wayOf(type) === "custom";
  return (
    <ChangeDialog
      operation={`supplier-type:${type.kind}`}
      title={t("upstream.add")}
      intro={
        <>
          {header}
          <p>{t("upstream.addDialog.lede")}</p>
        </>
      }
      action={t("upstream.addDialog.action")}
      verdict
      fields={(error) => (
        <>
          <ConnectedAccounts
            read={accounts.query}
            connected={connected}
            value={choice.to}
            onChange={(to) => choose({ to })}
          />
          {custom && choice.to === "" ? <ConnectionPaste /> : null}
          {choice.to === "" ? (
            <NewFields type={type} choice={choice} onChoose={choose} error={error} />
          ) : (
            <>
              <TypeFields fields={keysAndSettings(type)} error={error} />
              <LimitFields error={error} />
            </>
          )}
        </>
      )}
      read={(values) => readTyped(type, choice, values, t)}
      send={(input, { reason, key }) => sendTyped(type, input, reason, key, onMade)}
      explain={(error) => (error instanceof NonePassed ? noneText(t, error.checks) : undefined)}
      done={(added) => <Result added={added} />}
      onClose={onClose}
    />
  );
}

// What more keys of a direct API connected already take: the keys, and the type's settings for them.
// The accounts the keys can be added to, or the failure of reading them: leaving them out would look like there are none.
function ConnectedAccounts({
  read,
  connected,
  value,
  onChange,
}: {
  read: ReturnType<typeof useAllSuppliers>["query"];
  connected: AdminSchemas["Supplier"][];
  value: string;
  onChange: (to: string) => void;
}) {
  const { t } = useTranslation();
  if (read.isError) {
    return (
      <DataState query={read} compact>
        {() => null}
      </DataState>
    );
  }
  if (connected.length === 0) return null;
  return (
    <Select
      label={t("upstream.addDialog.to")}
      name="to"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {connected.map((supplier) => (
        <option key={supplier.id} value={supplier.id}>
          {supplier.name}
        </option>
      ))}
      <option value="">{t("upstream.addDialog.newApi")}</option>
    </Select>
  );
}

const keysAndSettings = (type: SupplierType) =>
  [...(formOf(type)?.fields ?? []), ...type.fields].filter((field) => field.kind === "keys" || field.kind === "text");

const askedOf = (type: SupplierType, form: string) => [...(formOf(type, form)?.fields ?? []), ...type.fields];

type ChoiceProps = {
  type: SupplierType;
  choice: Choice;
  onChoose: (next: Partial<Choice>) => void;
  error: unknown;
};

// A new supplier's fields, in the descriptor's order: where it is connected, the credential's form and fields, the
// type's fields, the limits and the name.
function NewFields(props: ChoiceProps) {
  const { type, choice, onChoose, error } = props;
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <>
      <WhereFields {...props} />
      {type.forms.length > 1 ? (
        <SegmentedControl
          label={t("upstream.types.form")}
          value={choice.form}
          options={type.forms.map((form) => ({ value: form.name, label: formLabel(t, form.name) }))}
          onChange={(form) => onChoose({ form })}
        />
      ) : null}
      <TypeFields key={choice.form} fields={askedOf(type, choice.form)} error={error} />
      <LimitFields error={error} />
      <EgressSelect />
      <Field
        label={t("upstream.addDialog.name")}
        placeholder={t("upstream.addDialog.namePlaceholder")}
        name="name"
        defaultValue={type.entries.length > 0 ? type.name : ""}
        maxLength={200}
        autoComplete="off"
        error={errors.field(error, "name")}
      />
    </>
  );
}

// An entry as the choice of entries shows it: a vendor whose account, not the address, decides the price list names the
// account the entry is for.
function entryLabel(t: T, e: SupplierType["entries"][number]): string {
  const where = { origin: e.origin, currency: e.currency };
  return e.account === undefined
    ? t("upstream.types.entryOption", where)
    : t("upstream.types.entryAccountOption", { ...where, account: e.account });
}

// Where a new supplier is connected: a choice of price entry when the type has several, or, for a type without
// entries, the address, the currency and (for a direct API) the family a person gives.
function WhereFields({ type, choice, onChoose, error }: ChoiceProps) {
  const { t } = useTranslation();
  const errors = useErrors();
  const entry = type.entries.find((e) => e.id === choice.entry);
  const families = choosableFamilies(type);
  return (
    <>
      {type.entries.length > 1 ? (
        <Select
          label={t("upstream.types.entry")}
          hint={entry?.models === undefined ? undefined : t("upstream.types.entryModels", { count: entry.models })}
          name="entry"
          value={choice.entry}
          onChange={(event) => onChoose({ entry: event.target.value })}
          options={type.entries.map((e) => ({ value: e.id, label: entryLabel(t, e) }))}
        />
      ) : null}
      {type.entries.length === 0 ? (
        <>
          <Field
            label={t("upstream.addDialog.origin")}
            hint={t("upstream.addDialog.originHint")}
            name="origin"
            type="url"
            inputMode="url"
            placeholder="https://api.example.com"
            autoComplete="off"
            spellCheck={false}
            maxLength={255}
            error={errors.field(error, "origin")}
          />
          {type.mode === "direct" && families.length > 0 ? (
            <Select
              label={t("upstream.addDialog.format")}
              name="format"
              defaultValue={families[0]}
              options={families.map((value) => ({ value, label: t(`upstream.addDialog.formats.${value}`) }))}
            />
          ) : null}
          <Field
            label={t("upstream.addDialog.currency")}
            hint={t("upstream.addDialog.currencyHint")}
            name="settlement_currency"
            defaultValue="USD"
            maxLength={3}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="characters"
            error={errors.field(error, "settlement_currency")}
          />
        </>
      ) : null}
    </>
  );
}

function readTyped(type: SupplierType, choice: Choice, values: Record<string, string>, t: T): Typed | Problem {
  const limits = readLimits(values, t);
  if (isProblem(limits)) return limits;
  if (choice.to !== "") {
    const read = readFields(keysAndSettings(type), values, t);
    if (isProblem(read)) return read;
    return { to: choice.to, body: { keys: read.keys ?? [], fields: read.fields, ...limits } };
  }
  const where = readWhere(type, choice, values, t);
  if (isProblem(where)) return where;
  const read = readFields(askedOf(type, choice.form), values, t);
  if (isProblem(read)) return read;
  const name = (values.name ?? "").trim();
  if (!name) return { problem: t("upstream.addDialog.problems.name") };
  const form = type.forms.length > 1 ? choice.form : undefined;
  const egress_id = values.egress_id || undefined;
  return { to: null, body: { name, ...where, form, ...read, ...limits, egress_id } };
}

// Where a new supplier is connected: the entry chosen, or for a type without entries the address, the currency and,
// for a direct API, the family a person chooses.
function readWhere(type: SupplierType, choice: Choice, values: Record<string, string>, t: T) {
  if (type.entries.length > 0) return { entry: choice.entry };
  const at = (values.origin ?? "").trim().replace(/\/+$/, "");
  const currency = (values.settlement_currency ?? "").trim().toUpperCase();
  if (!origin.test(at)) return { problem: t("upstream.addDialog.problems.origin") };
  if (!/^[A-Z]{3}$/.test(currency)) return { problem: t("upstream.addDialog.problems.currency") };
  const families = choosableFamilies(type);
  const format = type.mode === "direct" ? (families.find((f) => f === values.format) ?? families[0]) : undefined;
  return { origin: at, settlement_currency: currency, format };
}

async function sendTyped(type: SupplierType, input: Typed, reason: string, key: string, onMade: (id: string) => void) {
  const header = { "Idempotency-Key": key };
  if (input.to !== null) {
    const sent = await unwrapChange(
      adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/keys", {
        params: { path: { supplier_id: input.to }, header },
        body: { ...input.body, reason },
      }),
    );
    if (nonePassed(sent.data.data)) throw new NonePassed(sent.data.data);
    return { ...sent, data: { checks: sent.data.data, supplierId: input.to } };
  }
  const sent = await unwrapChange(
    adminApi.POST("/api/admin/v1/supplier-types/{kind}/suppliers", {
      params: { path: { kind: type.kind }, header },
      body: { ...input.body, reason },
    }),
  );
  if (!sent.data.supplier && nonePassed(sent.data.checks)) throw new NonePassed(sent.data.checks);
  if (sent.data.supplier) onMade(sent.data.supplier.id);
  return { ...sent, data: { checks: sent.data.checks, supplierId: sent.data.supplier?.id } };
}

// A check of every key or region that kept none (HTTP 200 with every one failed): nothing was stored, so the dialog
// treats it as a refusal, keeps what was typed and says what each came to, for the person to fix and send again.
class NonePassed extends ApiError {
  constructor(readonly checks: Check[]) {
    super(422, null, { body: { error: { code: "unprocessable", message: "no key or region passed its check" } } });
  }
}
const nonePassed = (checks: readonly Check[]) =>
  checks.length > 0 && checks.every((check) => check.outcome !== "passed");
const noneText = (t: T, checks: readonly Check[]) =>
  t("upstream.wizard.nonePassed", { checks: checks.map((check) => checkText(t, check)).join("；") });

// 有现成的连接信息可以整段贴进来: an address, keys or a curl command, read on 识别 (readConnection) and merged into the
// fields below, as if typed there: what it found replaces those fields only, and every other field keeps what was typed.
// A paste that is ambiguous (two targets, a header's address) fills nothing and says so. The box itself is not sent: it
// has no name. A relay reached with one token and no management login is added here, which its hint says.
function ConnectionPaste() {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState("");
  const [said, setSaid] = useState<string>();
  const recognise = () => {
    const read = readConnection(typed);
    if ("problem" in read) {
      setSaid(t(`upstream.wizard.paste.${read.problem}`));
      return;
    }
    const form = box.current?.closest("form");
    if (read.origin) typeInto(form?.querySelector<HTMLInputElement>("input[name=origin]"), read.origin);
    if (read.keys.length > 0)
      typeInto(form?.querySelector<HTMLTextAreaElement>("textarea[name=keys]"), read.keys.join("\n"));
    setSaid(t("upstream.wizard.paste.found", { origin: read.origin ?? "—", count: read.keys.length }));
  };
  return (
    <div ref={box}>
      <Stack gap={8}>
        <TextArea
          label={t("upstream.wizard.paste.label")}
          hint={said ?? t("upstream.wizard.paste.hint")}
          rows={3}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <Cluster>
          <ActionButton size="sm" onClick={recognise} disabled={typed.trim() === ""}>
            {t("upstream.wizard.paste.read")}
          </ActionButton>
        </Cluster>
      </Stack>
    </div>
  );
}

// A value put into a field as typing would: through the element's own setter and an input event, so a field React
// controls (the keys box) takes it as typed and an uncontrolled one (the address) keeps it.
function typeInto(field: HTMLInputElement | HTMLTextAreaElement | null | undefined, value: string) {
  if (!field) return;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set;
  setter?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
