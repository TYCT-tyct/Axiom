import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { AdminCard, DataTable } from "@axiom/boards/ds";
import {
  ActionButton,
  EmptyState,
  LinkButton,
  Note,
  PaceBar,
  Reminder,
  Switch,
  Text,
  useFormat,
  useSelection,
} from "@axiom/ui";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLines } from "../lines";
import { Code } from "../parts";
import type { SupplierView } from "../queries";
import { CostRatioDialog } from "./dialogs";
import { GroupsPicked } from "./groups-picked";
import { Rate, useTraffic } from "./parts";
import { Setup } from "./setup";
import { groupMove } from "./supplier-account";
import { AddKeysDialog, ConnectGroupDialog, PauseGroupDialog } from "./supplier-dialogs";
import { SupplierFigures } from "./supplier-figures";
import { credentialName, modeOf, percentOf } from "./upstream";

type Group = AdminSchemas["SupplierGroup"];
type Credential = AdminSchemas["SupplierCredential"];
type Open = { kind: "connect" | "pause"; group: Group } | { kind: "paste" };

// A ratio change or a new group is news for a week (the queue's ratio_changed and group_added look as far back).
const week = 7 * 24 * 60 * 60 * 1000;
const recent = (at: string | undefined) => at !== undefined && Date.now() - Date.parse(at) < week;

// 分组, or 线路 for a direct API and a cloud platform (adPg_supplier's groups tab): the checklist while the channel is
// not ready, how its traffic and balance stand, and every group the relay lists, taken in or not.
export default function GroupsTab({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const relay = modeOf(detail.supplier) === "relay";
  const { supplier } = detail;
  return (
    <>
      {supplier.status_reason ? (
        <Note title={t(`suppliers.state.${supplier.status}`)}>{supplier.status_reason}</Note>
      ) : null}
      <Setup detail={detail} />
      <SupplierFigures detail={detail} />
      {relay ? <GroupTable detail={detail} /> : <LineTable detail={detail} />}
    </>
  );
}

// The credential a group's calls go with, if it has one that is not erased.
const credentialOf = (credentials: readonly Credential[], group: Group) =>
  credentials.find((credential) => credential.group_id === group.id && credential.status !== "erased");

function GroupTable({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const format = useFormat();
  const traffic = useTraffic();
  const manage = can(useSession(), "suppliers.manage") && detail.supplier.status !== "removed";
  const [open, setOpen] = useState<Open | null>(null);
  const selection = useSelection(detail.supplier.id);
  const { groups, credentials } = detail;
  const toggle = (group: Group) => {
    // A group with no token yet, which the sync would have to make one for, is connected with one in the same change
    // (groupMove).
    const move = groupMove(group, credentialOf(credentials, group) !== undefined, group.selected ? "off" : "on");
    setOpen({ kind: move === "connect" ? "connect" : "pause", group });
  };
  const columns = groupColumns({
    t,
    format,
    traffic,
    credentials,
    manage,
    toggle,
    paste: () => setOpen({ kind: "paste" }),
  });
  return (
    <AdminCard
      layout="table"
      foot={t("upstream.groups.foot")}
      title={t("upstream.groups.title")}
      actions={
        groups.length === 0 ? undefined : (
          <Text as="span" size="sm" tone="faint" numeric>
            {t("upstream.groups.inUse", { count: groups.filter((g) => g.selected).length, all: groups.length })}
          </Text>
        )
      }
    >
      {groups.length === 0 ? (
        <EmptyState compact title={t("suppliers.groups.empty.title")}>
          {t("suppliers.groups.empty.body")}
        </EmptyState>
      ) : (
        <DataTable
          label={t("upstream.groups.title")}
          rows={groups}
          rowKey={(group) => group.id}
          columns={columns}
          select={manage ? { selection, label: (group) => group.name } : undefined}
        />
      )}
      <GroupDialogs detail={detail} open={open} onClose={() => setOpen(null)} />
      {manage ? <GroupsPicked detail={detail} selection={selection} /> : null}
    </AdminCard>
  );
}

function GroupDialogs({ detail, open, onClose }: { detail: SupplierView; open: Open | null; onClose: () => void }) {
  const { supplier, groups } = detail;
  switch (open?.kind) {
    case "connect":
      return <ConnectGroupDialog supplier={supplier} group={open.group} groups={groups} onClose={onClose} />;
    case "pause":
      return <PauseGroupDialog supplier={supplier} group={open.group} onClose={onClose} />;
    case "paste":
      return <AddKeysDialog supplier={supplier} groups={groups} onClose={onClose} />;
    default:
      return null;
  }
}

// A group's share of the traffic, as a short bar and the figure; a group not taken in has none.
function Share({ group, share }: { group: Group; share: number | undefined }) {
  const { t } = useTranslation();
  if (!group.selected || share === undefined) return "—";
  return (
    <>
      <PaceBar label={t("upstream.groups.shareBar", { name: group.name })} value={share} max={1} width={48} />
      <Text as="span" size="sm" tone="muted" numeric>
        {percentOf(share)}
      </Text>
    </>
  );
}

type Columns = {
  t: TFunction<"admin">;
  format: ReturnType<typeof useFormat>;
  traffic: ReturnType<typeof useTraffic>;
  credentials: readonly Credential[];
  manage: boolean;
  toggle: (group: Group) => void;
  paste: () => void;
};

// The groups table's columns (adPg_supplier's adgt): the name, the ratio and its change, the models, the token, how it
// does and its traffic, which only a session that may read the monitor has, and the switch at the end.
function groupColumns({ t, format, traffic, credentials, manage, toggle, paste }: Columns) {
  const share = traffic
    ? [
        {
          key: "share",
          header: t("upstream.groups.col.share"),
          align: "end" as const,
          from: "md" as const,
          cell: (group: Group) => <Share group={group} share={traffic.ofGroup(group.id).share} />,
        },
      ]
    : [];
  return [
    { key: "name", header: t("upstream.groups.col.name"), cell: (group: Group) => <GroupName group={group} /> },
    {
      key: "ratio",
      header: t("upstream.groups.col.ratio"),
      align: "end" as const,
      cell: (group: Group) =>
        group.previous_ratio !== undefined && recent(group.ratio_changed_at) ? (
          <Text as="span" tone="warn" numeric>
            {`${format.decimal(group.previous_ratio)} → ${format.decimal(group.ratio)}`}
          </Text>
        ) : (
          format.decimal(group.ratio)
        ),
    },
    {
      key: "models",
      header: t("upstream.groups.col.models"),
      align: "end" as const,
      from: "md" as const,
      cell: (group: Group) => (group.model_count === undefined ? "—" : format.number(group.model_count)),
    },
    {
      key: "token",
      header: t("upstream.groups.col.token"),
      from: "lg" as const,
      cell: (group: Group) => (
        <Token group={group} token={credentialOf(credentials, group)} manage={manage} onPaste={paste} />
      ),
    },
    {
      key: "rate",
      header: t("upstream.groups.col.rate"),
      cell: (group: Group) => <GroupState group={group} rate={traffic?.ofGroup(group.id).rate} />,
    },
    ...share,
    {
      key: "on",
      header: t("upstream.groups.col.on"),
      cell: (group: Group) => (
        <Switch
          label={t(group.selected ? "upstream.groups.switchOff" : "upstream.groups.switchOn", { name: group.name })}
          checked={group.selected}
          disabled={!manage || (!group.selected && !group.present)}
          onChange={() => toggle(group)}
        />
      ),
    },
  ];
}

function GroupName({ group }: { group: Group }) {
  const { t } = useTranslation();
  const fresh = !group.selected && !group.codename && recent(group.first_seen_at);
  return (
    <>
      <Code>{group.name}</Code>
      {fresh ? (
        <>
          {" "}
          <Reminder kind="new" />
        </>
      ) : null}
      {group.description ? (
        <Text size="sm" tone="muted">
          {group.description}
        </Text>
      ) : null}
      {group.key_state === "failed" && group.key_reason ? (
        <Text size="sm" tone="bad">
          {t(`suppliers.groups.keyReason.${group.key_reason}`)}
        </Text>
      ) : null}
    </>
  );
}

function Token({
  group,
  token,
  manage,
  onPaste,
}: {
  group: Group;
  token: Credential | undefined;
  manage: boolean;
  onPaste: () => void;
}) {
  const { t } = useTranslation();
  if (token) return <Code>{credentialName(token)}</Code>;
  if (!group.selected) {
    return (
      <Text as="span" tone="muted">
        {t("upstream.groups.makeAtConnect")}
      </Text>
    );
  }
  return manage ? <LinkButton onClick={onPaste}>{t("upstream.groups.paste")}</LinkButton> : "—";
}

function GroupState({ group, rate }: { group: Group; rate: number | undefined }) {
  const { t } = useTranslation();
  const said = !group.present
    ? "gone"
    : !group.selected
      ? group.codename
        ? "paused"
        : "notTaken"
      : rate === undefined
        ? "waiting"
        : undefined;
  return said ? (
    <Text as="span" tone="muted">
      {t(`upstream.groups.${said}`)}
    </Text>
  ) : (
    <Rate rate={rate} />
  );
}

// 线路 for a direct API or a cloud platform: its one line, how it does, and the keys or regions it calls with.
function LineTable({ detail }: { detail: SupplierView }) {
  const { t } = useTranslation();
  const format = useFormat();
  const traffic = useTraffic();
  const { byGroup } = useLines();
  const line = detail.groups.find((group) => group.selected);
  return (
    <AdminCard
      layout="table"
      title={t("upstream.lines.title")}
      lede={t("upstream.lines.lede")}
      actions={line ? <EditCostRatio supplier={detail.supplier} ratio={line.ratio} /> : undefined}
    >
      {!line ? (
        <EmptyState compact title={t("upstream.lines.none")} />
      ) : (
        <DataTable
          label={t("upstream.lines.title")}
          rows={[line]}
          rowKey={(group) => group.id}
          columns={[
            {
              key: "line",
              header: t("upstream.lines.col.line"),
              cell: (group) => byGroup.get(group.id)?.name ?? detail.supplier.name,
            },
            {
              key: "ratio",
              header: t("upstream.costRatio.label"),
              align: "end",
              cell: (group) => format.decimal(group.ratio),
            },
            {
              key: "rate",
              header: t("upstream.lines.col.rate"),
              cell: (group) => <Rate rate={traffic?.ofGroup(group.id).rate} />,
            },
            {
              key: "first",
              header: t("upstream.lines.col.firstToken"),
              align: "end",
              from: "md",
              cell: (group) => {
                const ms = traffic?.ofGroup(group.id).firstTokenMs;
                return ms === undefined ? "—" : t("upstream.lines.seconds", { value: (ms / 1000).toFixed(2) });
              },
            },
            {
              key: "accounts",
              header: t("upstream.lines.col.accounts"),
              from: "md",
              cell: (group) =>
                t("upstream.lines.keysCount", {
                  count: detail.credentials.filter((c) => c.group_id === group.id && c.status !== "erased").length,
                }),
            },
          ]}
        />
      )}
    </AdminCard>
  );
}

function EditCostRatio({ supplier, ratio }: { supplier: AdminSchemas["Supplier"]; ratio: string }) {
  const { t } = useTranslation();
  const manage = can(useSession(), "suppliers.manage");
  const [editing, setEditing] = useState(false);
  if (!manage || supplier.status === "removed" || supplier.status === "removing") return null;
  return (
    <>
      <ActionButton size="sm" onClick={() => setEditing(true)}>
        {t("upstream.costRatio.edit")}
      </ActionButton>
      {editing ? <CostRatioDialog supplier={supplier} before={ratio} onClose={() => setEditing(false)} /> : null}
    </>
  );
}
