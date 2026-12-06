import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { useErrors } from "@axiom/app";
import type { DiffRow } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { explainStopped, type Plan, planOf, runPlan } from "../bulk-run";
import { ChangeDialog } from "../change";
import { showRate } from "../models/price-fields";
import { listedModelsQuery } from "../queries";
import { raises } from "./floor";
import { publicationKey } from "./publication-key";

type Publication = AdminSchemas["PricePublication"];
type Schedule = AdminSchemas["PriceSchedule"];

// The input and output price of a schedule as the sale tab draws them, per million tokens.
const pair = (schedule: Schedule | undefined) =>
  schedule === undefined
    ? "—"
    : (["input", "output"] as const)
        .map((item) => (schedule.rates[item] === undefined ? "—" : showRate(item, schedule.rates[item])))
        .join(" / ");

// 发布 N 个新售价 (adA_pubAll): every proposal that waits and is not under the floor, each published as the one request
// of the publication API it is (candidate and current version fixed in it, a key of its own in the plan), so a proposal
// that moved since is refused on its own and the rest go on. The proposals under the floor are settled one by one.
export function PublishAllDialog({ rows, onClose }: { rows: readonly Publication[]; onClose: () => void }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const slugs = useQuery(listedModelsQuery);
  // The proposals as they were when the dialog opened: a refresh underneath does not change what the person confirms.
  const [targets] = useState(rows);
  const [plan] = useState(() => planOf<Publication>(targets));
  const name = (row: Publication) =>
    slugs.data?.data.find((model) => model.id === row.model_id)?.slug ?? row.model_id ?? "—";
  const diff: DiffRow[] = targets.map((row) => ({
    label: name(row),
    before: pair(row.current_schedule),
    after: pair(row.schedule),
  }));
  const told = (done: Plan<Publication, unknown>) => {
    const refused = targets
      .filter((row) => done.refused.has(publicationKey(row)))
      .map((row) =>
        t("pricing.publish.allWhy", { name: name(row), why: errors.message(done.refused.get(publicationKey(row))) }),
      );
    const published = done.answers.size;
    return [
      published > 0 || refused.length === 0 ? t("pricing.publish.allDone", { count: published }) : undefined,
      refused.length > 0 ? t("pricing.publish.allRefused", { names: refused.join("、") }) : undefined,
    ]
      .filter((line) => line !== undefined)
      .join("。");
  };
  return (
    <ChangeDialog
      operation={`price-publication:all:${targets.map(publicationKey).join(",")}`}
      title={t("pricing.publish.allTitle", { count: targets.length })}
      intro={<p>{t("pricing.publish.allIntro")}</p>}
      diff={diff}
      warn={
        targets.some((row) => raises(row.schedule, row.current_schedule)) ? t("pricing.publish.allRaises") : undefined
      }
      action={t("pricing.publish.allAction")}
      read={() => plan}
      send={(sent, { reason }) =>
        runPlan(sent, publicationKey, (row, key) =>
          unwrapChange(
            adminApi.POST("/api/admin/v1/pricing/publications/{model_id}", {
              params: { path: { model_id: row.model_id as string }, header: { "Idempotency-Key": key } },
              body: {
                candidate_id: row.candidate_id as string,
                current_id: row.current_id,
                confirmed: true,
                override_floor: false,
                reason,
              },
            }),
          ),
        )
      }
      explain={(error) => explainStopped<Publication>(t, error, name, errors.message)}
      done={() => null}
      toast={told}
      tellsReplay
      onClose={onClose}
    />
  );
}
