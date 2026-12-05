import type { AdminSchemas } from "@axiom/api";
import { ActionButton, EmptyState, Table, Td } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { Code, Head } from "../parts";
import type { Open } from "./open";

type OnOpen = ((open: Open) => void) | undefined;

function Empty({ what }: { what: "unbound" }) {
  const { t } = useTranslation();
  return (
    <EmptyState compact title={t(`suppliers.${what}.empty.title`)}>
      {t(`suppliers.${what}.empty.body`)}
    </EmptyState>
  );
}

// The keys the supplier lists that Axiom has not bound to a group, which a person can bind.
export function UnboundKeys({ keys, onOpen }: { keys: AdminSchemas["UpstreamKey"][]; onOpen: OnOpen }) {
  const { t } = useTranslation();
  if (keys.length === 0) {
    return <Empty what="unbound" />;
  }
  return (
    <Table label={t("suppliers.unbound.title")}>
      <Head
        cols={[
          [t("suppliers.credentials.key"), { main: true }],
          [t("suppliers.unbound.groupRef"), { from: "sm" }],
          t("suppliers.col.status"),
        ]}
        action={onOpen !== undefined}
      />
      <tbody>
        {keys.map((key) => (
          <tr key={key.ref}>
            <Td main>
              <Code>{key.ref}</Code>
            </Td>
            <Td from="sm">{key.group_ref ? <Code>{key.group_ref}</Code> : "—"}</Td>
            <Td>{t(`suppliers.unbound.state.${key.status}`)}</Td>
            {onOpen ? (
              <Td actions>
                <ActionButton size="sm" onClick={() => onOpen({ kind: "bind", key })}>
                  {t("suppliers.bind.action")}
                </ActionButton>
              </Td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
