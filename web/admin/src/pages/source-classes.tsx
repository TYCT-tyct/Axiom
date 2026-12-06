import { type AdminSchemas, ApiError, adminApi, unwrapChange, unwrapEmptyChange } from "@axiom/api";
import { AdminCard, DataTable, DrawerSection } from "@axiom/boards/ds";
import { ActionButton, Cluster, DataState, EmptyState, Field, Grid, Tag, Text, TextArea } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeDialog, isProblem, type Problem, useSnapshot } from "../change";
import { Code, ListTime, Named } from "../parts";
import { sourceClassesQuery } from "../queries";
import { ConditionRows, type Rules, readRules } from "../source-class-rules";

type Class = AdminSchemas["SourceClass"];

// EditorInput is what both the create and the edit dialog read from their form. The slug is absent when editing.
type EditorInput = {
  slug?: string;
  name: string;
  name_zh: string;
  description: string;
  position?: number;
  rules?: Rules;
};

// SourceClassesPage is the routing page's tab of source classes, in recognition order. The fallback is still a class
// like the others; it just has no conditions and is chosen when nothing matches.
export default function SourceClassesPage({ adding, onAdded }: { adding: boolean; onAdded: () => void }) {
  const { t } = useTranslation();
  const query = useQuery(sourceClassesQuery);
  // A node of the release before has no such operation. DataState would call that a missing page; say what it is.
  if (query.isError && query.error instanceof ApiError && query.error.status === 404) {
    return (
      <AdminCard title={t("sourceClasses.unavailableTitle")}>
        <Text tone="muted">{t("sourceClasses.unavailableBody")}</Text>
      </AdminCard>
    );
  }
  return (
    <DataState query={query}>
      {(view) => <Classes classes={view.classes} adding={adding} onAdded={onAdded} />}
    </DataState>
  );
}

// Editing is the open editor: a new class, or an existing one by slug. Every slug is a valid name for a class, "new"
// included, so creating is its own kind rather than a reserved slug.
type Editing = { kind: "create" } | { kind: "edit"; slug: string } | null;

// Classes is the list and the two dialogs it opens. The dialogs are mounted only while open, so each starts from the
// class as it was read and a stale revision is refused rather than silently applied.
export function Classes({
  classes,
  adding = false,
  onAdded = () => undefined,
}: {
  classes: Class[];
  // The page's 新建来源类别 was pressed: the create dialog is open until it closes (onAdded).
  adding?: boolean;
  onAdded?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const chinese = i18n.language.startsWith("zh");
  const [chosen, setEditing] = useState<Editing>(null);
  const editing = chosen ?? (adding ? ({ kind: "create" } as const) : null);
  const [retiring, setRetiring] = useState<string | null>(null);
  // Follow the class in the fetched list: a refresh after a stale revision brings the revision the dialog must now
  // send. The dialog itself keeps the copy it was opened with until it is filled again (useSnapshot).
  const edited = editing?.kind === "edit" ? classes.find((item) => item.slug === editing.slug) : undefined;
  const retired = retiring === null ? undefined : classes.find((item) => item.slug === retiring);
  const close = () => {
    setEditing(null);
    onAdded();
  };
  return (
    <>
      <AdminCard layout="table">
        {classes.length === 0 ? (
          <EmptyState title={t("sourceClasses.empty")} />
        ) : (
          <DataTable<Class>
            label={t("sourceClasses.listTitle")}
            rows={classes}
            rowKey={(item) => item.slug}
            onOpen={(item) => setEditing({ kind: "edit", slug: item.slug })}
            columns={classColumns(t, chinese, (slug) => setRetiring(slug))}
          />
        )}
      </AdminCard>
      {editing === null || (editing.kind === "edit" && edited === undefined) ? null : (
        <Editor key={edited?.slug ?? ""} cls={edited} onClose={close} />
      )}
      {retired === undefined ? null : <Retire key={retired.slug} cls={retired} onClose={() => setRetiring(null)} />}
    </>
  );
}

function classColumns(t: TFunction<"admin">, chinese: boolean, onRetire: (slug: string) => void) {
  return [
    {
      key: "position",
      header: t("sourceClasses.position"),
      width: 72,
      muted: true,
      cell: (item: Class) => item.position,
    },
    {
      key: "name",
      header: t("sourceClasses.colName"),
      cell: (item: Class) => <ClassName item={item} chinese={chinese} />,
    },
    {
      key: "slug",
      header: t("sourceClasses.colSlug"),
      from: "sm" as const,
      cell: (item: Class) => <Code>{item.slug}</Code>,
    },
    {
      key: "match",
      header: t("sourceClasses.colMatch"),
      from: "lg" as const,
      cell: (item: Class) =>
        item.rules.conditions.length === 0
          ? "—"
          : t(item.rules.match === "any" ? "sourceClasses.matchAny" : "sourceClasses.matchAll"),
    },
    {
      key: "rules",
      header: t("sourceClasses.colRules"),
      from: "lg" as const,
      muted: true,
      cell: (item: Class) =>
        item.rules.conditions.length === 0
          ? t("sourceClasses.noRules")
          : t("sourceClasses.rulesCount", { count: item.rules.conditions.length }),
    },
    {
      key: "updated",
      header: t("sourceClasses.updated"),
      align: "end" as const,
      cell: (item: Class) => <Updated item={item} onRetire={onRetire} />,
    },
  ];
}

function Updated({ item, onRetire }: { item: Class; onRetire: (slug: string) => void }) {
  const { t } = useTranslation();
  return (
    <Cluster gap={12} justify="end">
      <ListTime at={item.updated_at} />
      {item.system ? null : (
        <ActionButton size="sm" onClick={() => onRetire(item.slug)}>
          {t("sourceClasses.retire")}
        </ActionButton>
      )}
    </Cluster>
  );
}

// A class's name with its English one under it, and the tags of a built-in class and of the fallback.
function ClassName({ item, chinese }: { item: Class; chinese: boolean }) {
  const { t } = useTranslation();
  return (
    <Named
      name={nameOf(item, chinese)}
      lead={null}
      tags={
        <>
          {item.system ? <Tag>{t("sourceClasses.system")}</Tag> : null}
          {item.fallback ? <Tag>{t("sourceClasses.fallback")}</Tag> : null}
        </>
      }
      sub={chinese ? item.name : item.name_zh || item.description || t("sourceClasses.noDescription")}
    />
  );
}

function nameOf(item: Class, chinese: boolean) {
  // The Chinese name is what a Chinese page shows; without one, or in English, the English name is the name.
  return chinese ? item.name_zh || item.name : item.name;
}

function Editor({ cls, onClose }: { cls?: Class; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [snapshot, reload] = useSnapshot(cls);
  const current = cls ? snapshot : undefined;
  const shown = current ? nameOf(current, i18n.language.startsWith("zh")) : "";
  return (
    <ChangeDialog<EditorInput, Class>
      title={current ? t("sourceClasses.editTitle", { name: shown }) : t("sourceClasses.createTitle")}
      operation={current ? `source-class:${current.slug}` : "source-class:new"}
      intro={current ? undefined : <p>{t("sourceClasses.intro")}</p>}
      action={current ? t("sourceClasses.edit") : t("sourceClasses.add")}
      reload={current ? reload : undefined}
      fields={() => <EditorFields current={current} />}
      read={(values) => readEditorInput(values, current, t)}
      send={(input, { reason, key }) => saveEditor(current, input, reason, key)}
      done={(saved) => <p>{t("sourceClasses.saved", { name: nameOf(saved, i18n.language.startsWith("zh")) })}</p>}
      onClose={onClose}
    />
  );
}

function readEditorInput(
  values: Record<string, string>,
  current: Class | undefined,
  t: TFunction<"admin">,
): EditorInput | Problem {
  const identity = readIdentity(values, current, t);
  if (isProblem(identity)) {
    return identity;
  }
  const rules = current?.fallback ? undefined : readRules(values, t);
  if (rules !== undefined && isProblem(rules)) {
    return rules;
  }
  return { ...identity, rules };
}

type Identity = {
  slug?: string;
  name: string;
  name_zh: string;
  description: string;
  position?: number;
};

function readIdentity(
  values: Record<string, string>,
  current: Class | undefined,
  t: TFunction<"admin">,
): Identity | Problem {
  const text = (key: string) => values[key]?.trim() ?? "";
  const name = text("name");
  if (name.length < 1 || name.length > 100) {
    return { problem: t("sourceClasses.invalidName") };
  }
  const slug = text("slug");
  if (!current && !/^[a-z][a-z0-9-]{0,31}$/.test(slug)) {
    return { problem: t("sourceClasses.invalidSlug") };
  }
  const position = readPosition(text("position"));
  if (position === null) {
    return { problem: t("sourceClasses.invalidPosition") };
  }
  return {
    slug: current ? undefined : slug,
    name,
    name_zh: text("name_zh"),
    description: text("description"),
    position,
  };
}

// readPosition is undefined for an empty field (keep the position, or append when creating) and null when invalid.
function readPosition(text: string): number | undefined | null {
  if (text === "") {
    return undefined;
  }
  const position = Number(text);
  return Number.isInteger(position) && position >= 0 && position <= 1_000_000 ? position : null;
}

function EditorFields({ current }: { current?: Class }) {
  const { t } = useTranslation();
  return (
    <>
      {current ? (
        <Text>
          <Code>{current.slug}</Code>
        </Text>
      ) : (
        <Field label={t("sourceClasses.slug")} hint={t("sourceClasses.slugHint")} name="slug" maxLength={32} />
      )}
      <Grid min="16rem">
        <Field label={t("sourceClasses.name")} name="name" defaultValue={current?.name} maxLength={100} required />
        <Field label={t("sourceClasses.nameZh")} name="name_zh" defaultValue={current?.name_zh} maxLength={100} />
      </Grid>
      <TextArea
        label={t("sourceClasses.descriptionField")}
        hint={t("sourceClasses.descriptionHint")}
        name="description"
        defaultValue={current?.description}
        maxLength={500}
        rows={2}
      />
      <Field
        label={t("sourceClasses.positionField")}
        hint={t("sourceClasses.positionHint")}
        name="position"
        type="number"
        min={0}
        max={1_000_000}
        defaultValue={current?.position}
        disabled={current?.fallback}
      />
      {current && (
        <DrawerSection title={t("sourceClasses.lines")}>
          {current.lines?.length ? (
            <ul className="adlist flat">
              {current.lines.map((line) => (
                <li className="adli" key={line.codename}>
                  <span className="adln">{line.codename}</span>
                  <span className="adlit">
                    <b>{line.name}</b>
                    <span>{t("sourceClasses.endpoints", { count: line.endpoints })}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t(current.lines ? "sourceClasses.noLines" : "sourceClasses.awaitingSnapshot")}</p>
          )}
        </DrawerSection>
      )}
      {current?.fallback ? (
        <Text tone="muted">{t("sourceClasses.fallbackRules")}</Text>
      ) : (
        <ConditionRows initial={current?.rules} />
      )}
    </>
  );
}

function saveEditor(current: Class | undefined, input: EditorInput, reason: string, key: string) {
  if (current) {
    return unwrapChange(
      adminApi.PUT("/api/admin/v1/source-classes/{slug}", {
        params: { path: { slug: current.slug }, header: { "Idempotency-Key": key } },
        body: {
          name: input.name,
          name_zh: input.name_zh,
          description: input.description,
          position: input.position,
          rules: input.rules,
          rev: current.revision,
          reason,
        },
      }),
    );
  }
  return unwrapChange(
    adminApi.POST("/api/admin/v1/source-classes", {
      params: { header: { "Idempotency-Key": key } },
      body: {
        slug: input.slug ?? "",
        name: input.name,
        name_zh: input.name_zh,
        description: input.description,
        position: input.position,
        rules: input.rules ?? { match: "all", conditions: [] },
        reason,
      },
    }),
  );
}

function Retire({ cls, onClose }: { cls: Class; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [read, reload] = useSnapshot(cls);
  const shown = nameOf(read, i18n.language.startsWith("zh"));
  return (
    <ChangeDialog<{ rev: number }, null>
      title={t("sourceClasses.retireTitle", { name: shown })}
      operation={`source-class-retire:${cls.slug}`}
      intro={<p>{t("sourceClasses.retireIntro")}</p>}
      action={t("sourceClasses.retireAction")}
      danger
      confirm={read.slug}
      reload={reload}
      read={() => ({ rev: read.revision })}
      send={({ rev }, { reason, key }) =>
        unwrapEmptyChange(
          adminApi.DELETE("/api/admin/v1/source-classes/{slug}", {
            params: { path: { slug: read.slug }, header: { "Idempotency-Key": key } },
            body: { rev, reason },
          }),
        )
      }
      done={() => <p>{t("sourceClasses.retired", { name: shown })}</p>}
      onClose={onClose}
    />
  );
}
