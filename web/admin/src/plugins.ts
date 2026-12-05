import { ApiError } from "@axiom/api";

// The plugins the gateway runs for a request, by the ID a request names them with (api/admin.yaml AdminPlugin).
export const adminPlugins = ["web", "file-parser"] as const;
export type AdminPlugin = (typeof adminPlugins)[number];

// A plugin in the address is one of the two, or nothing.
export function callPlugin(value: unknown): AdminPlugin | undefined {
  return adminPlugins.includes(value as AdminPlugin) ? (value as AdminPlugin) : undefined;
}

// Whether a request of the plugin list is one the search and the result filter ask for: the text is in its account or its
// model (any case), and, when only failures are asked for, a plugin run of it failed.
export function pluginCallMatches(
  call: { account_id?: string; model?: string; plugins?: readonly { ok: boolean }[] },
  text: string,
  failedOnly: boolean,
): boolean {
  const needle = text.trim().toLowerCase();
  const found = !needle || [call.account_id, call.model].some((field) => field?.toLowerCase().includes(needle));
  return found && (!failedOnly || (call.plugins ?? []).some((run) => !run.ok));
}

// A section whose operation the node has not built yet answers 501: the page leaves the section out, quietly, and it
// shows by itself once the node answers (the contract's operations land before their backends do).
export const notBuilt = (error: unknown) => error instanceof ApiError && error.status === 501;
