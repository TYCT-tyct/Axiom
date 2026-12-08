import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { Field, Select, Stack } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { ChangeDialog, type Problem, useSnapshot } from "../change";
import { Code, State } from "../parts";
import { type Check, readiness } from "./readiness";
import { readSpec, SpecFields } from "./spec-fields";

type Model = AdminSchemas["Model"];
const params = (model: Model, key: string) => ({ path: { model_id: model.id }, header: { "Idempotency-Key": key } });

// One check of the listing gate: the dot's colour is not the only word of the outcome (WCAG 1.4.1), and the requirement
// is named after it, so a check that fails does not read as satisfied.
export function ReadyCheck({ check }: { check: Check }) {
  const { t } = useTranslation();
  return (
    <State tone={check.ok ? "good" : "warn"}>
      {t("models.ready.line", {
        result: t(check.ok ? "models.ready.pass" : "models.ready.fail"),
        check: t(`models.ready.${check.key}`),
      })}
    </State>
  );
}

// Replaces the baseline spec as of the revision the person read; the old one stays in the change history.
export function SpecDialog({ model: live, onClose }: { model: Model; onClose: () => void }) {
  const { t } = useTranslation();
  const [model, reload] = useSnapshot(live);
  return (
    <ChangeDialog
      operation={`model-spec:${model.id}`}
      reload={reload}
      title={t("models.spec.title")}
      intro={<p>{t("models.spec.intro")}</p>}
      action={t("models.spec.action")}
      fields={() => <SpecFields spec={model.spec} />}
      read={(values) => readSpec(values, t("models.spec.otherInvalid"))}
      send={(spec, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/models/{model_id}/spec", {
            params: params(model, key),
            body: { rev: model.rev, spec, reason },
          }),
        )
      }
      done={() => <p>{t("models.spec.done")}</p>}
      onClose={onClose}
    />
  );
}

type Named = Omit<AdminSchemas["NameAdd"], "reason">;

// A name is written as the vendor writes it. Names are never changed or removed, and no name can mean two models, so a
// name is added with care; only public names can be called by users.
export function NameDialog({ model, onClose }: { model: Model; onClose: () => void }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const read = (values: Record<string, string>): Named | Problem => {
    const name = (values.name ?? "").trim();
    return name
      ? { name, visibility: values.visibility === "internal" ? "internal" : "public" }
      : { problem: t("models.names.invalid") };
  };
  return (
    <ChangeDialog
      operation={`model-names:${model.id}`}
      title={t("models.names.title")}
      intro={<p>{t("models.names.intro")}</p>}
      action={t("models.names.action")}
      fields={(error) => (
        <>
          <Field
            label={t("models.names.name")}
            name="name"
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
            defaultValue={model.slug}
            error={errors.field(error, "name")}
          />
          <Select label={t("models.names.visibility")} name="visibility" defaultValue="public">
            <option value="public">{t("models.names.public")}</option>
            <option value="internal">{t("models.names.internal")}</option>
          </Select>
        </>
      )}
      read={read}
      send={(name, { reason, key }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/models/{model_id}/names", {
            params: params(model, key),
            body: { ...name, reason },
          }),
        )
      }
      done={() => <p>{t("models.names.done")}</p>}
      onClose={onClose}
    />
  );
}

// Putting a draft on sale passes the review gate, which says what is missing when it fails; retiring takes a model out
// of use for good, and its names are never used again.
export function ModelStatusDialog({
  model: live,
  to,
  onClose,
}: {
  model: Model;
  to: "listed" | "retired";
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [model, reload] = useSnapshot(live);
  const checks = to === "listed" ? readiness(model) : [];
  return (
    <ChangeDialog
      operation={`model-status:${model.id}:${to}`}
      reload={reload}
      title={t(`models.status.${to}.title`, { slug: model.slug })}
      intro={
        <>
          <p>{t(`models.status.${to}.body`)}</p>
          {checks.length > 0 ? (
            <Stack gap={4}>
              {checks.map((check) => (
                <div key={check.key}>
                  <ReadyCheck check={check} />
                </div>
              ))}
            </Stack>
          ) : null}
        </>
      }
      action={t(`models.status.${to}.action`)}
      danger={to === "retired"}
      // Listing a model shows it to every user; retiring it is a removal, which danger already says.
      risk={to === "listed" ? "public" : undefined}
      confirmName={to === "retired" ? model.slug : undefined}
      read={() => to}
      send={(status, { reason, key }) =>
        unwrapChange(
          adminApi.PUT("/api/admin/v1/models/{model_id}/status", {
            params: params(model, key),
            body: { status, rev: model.rev, reason },
          }),
        )
      }
      done={(changed) => (
        <p>
          <Code>{changed.slug}</Code>
          {": "}
          {t(`models.state.${changed.status}`)}
        </p>
      )}
      onClose={onClose}
    />
  );
}
