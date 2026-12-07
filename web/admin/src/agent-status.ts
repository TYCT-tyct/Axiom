import type { AdminSchemas } from "@axiom/api";

type Credential = AdminSchemas["OperationsCredential"];

// agentStatus is what the credentials say of the operations agent: it can act while one is neither revoked nor expired,
// and its last request is the latest any of them was used. With more credentials than were read, neither is known.
export function agentStatus(credentials: readonly Credential[] | undefined, more: boolean, now: number) {
  if (!credentials || more) return { kind: "unknown" } as const;
  if (!credentials.some((one) => !one.revoked_at && Date.parse(one.expires_at) > now)) {
    return { kind: "none" } as const;
  }
  const used = credentials.flatMap((one) => (one.last_used_at ? [one.last_used_at] : []));
  const last = used.reduce<string | undefined>(
    (a, b) => (a === undefined || Date.parse(b) > Date.parse(a) ? b : a),
    undefined,
  );
  return { kind: "active", last } as const;
}
