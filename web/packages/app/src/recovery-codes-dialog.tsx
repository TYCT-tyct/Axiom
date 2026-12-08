import type { Schemas } from "@axiom/api";
import { Button, Cluster, CodeBlock, CopyButton, Dialog, FormError, Stack, Text } from "@axiom/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useErrors } from "./errors";
import { useStartSession } from "./session";

type Change = Schemas["FactorChange"];

// Recovery codes exist only in the answer that makes them. The dialog that shows them does not close on Escape or a
// click outside, so they cannot be lost by accident, and it lives above the pages: changing a factor gives this device
// a new session, which can move the page underneath (a first factor ends the sign-in's setup step), and the codes must
// stay until the user has kept them. Keeping them adopts the new session; if that fails the codes stay, with the
// reason, and the button tries again.
export default function RecoveryCodes({ change, onClose }: { change: Change; onClose: () => void }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const start = useStartSession();
  const keep = useMutation({ mutationFn: () => start(change.csrf_token), onSuccess: onClose });
  return (
    <Dialog title={t("security.codes.title")} onClose={onClose} dismissible={false}>
      <Stack>
        <Text tone="muted">{t("security.codes.body")}</Text>
        <CodeBlock as="ul">
          {change.recovery_codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </CodeBlock>
        {keep.isError ? <FormError>{errors.message(keep.error)}</FormError> : null}
        <Cluster justify="between">
          <CopyButton text={change.recovery_codes.join("\n")} />
          <Button variant="primary" size="md" onClick={() => keep.mutate()} disabled={keep.isPending}>
            {t("security.codes.done")}
          </Button>
        </Cluster>
      </Stack>
    </Dialog>
  );
}
