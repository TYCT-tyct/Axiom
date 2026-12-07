import type { AdminSchemas } from "@axiom/api";
import {
  CreateCredentialDialog,
  CredentialSecretDialog,
  type RevealedSecret,
  RevokeCredentialDialog,
  RotateCredentialDialog,
} from "./operations-credential-dialogs";

type Credential = AdminSchemas["OperationsCredential"];
export type Open =
  | { kind: "create" }
  | { kind: "rotate" | "revoke"; credential: Credential }
  | { kind: "secret"; secret: RevealedSecret }
  | null;

export default function OpenCredentialDialog({ open, setOpen }: { open: Open; setOpen: (next: Open) => void }) {
  const close = () => setOpen(null);
  const reveal = (secret: RevealedSecret) => setOpen({ kind: "secret", secret });
  if (open?.kind === "create") {
    return <CreateCredentialDialog onReveal={reveal} onClose={close} />;
  }
  if (open?.kind === "rotate") {
    return <RotateCredentialDialog credential={open.credential} onReveal={reveal} onClose={close} />;
  }
  if (open?.kind === "revoke") {
    return <RevokeCredentialDialog credential={open.credential} onClose={close} />;
  }
  if (open?.kind === "secret") {
    return <CredentialSecretDialog secret={open.secret} onClose={close} />;
  }
  return null;
}
