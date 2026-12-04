// What ⌘K finds beyond the pages and settings (the design's 能搜页面、用户、订单、请求 ID), each looked up on the
// server: users by the start of their email; an order by its whole number, in the minute around when the number was
// made (an order's ID is a UUIDv7 TypeID, made with the order), as there is no read of one order; and a request by its
// whole ID over the usage records' longest window. A result is listed only once the server has found it, and each
// leads to the page that opens it with nothing else in the address, so a filter left on that page cannot hide it.

export type FoundUser = { id: string; email: string };
export type FoundOrder = { id?: string };
export type FoundCall = { id?: string; at?: string };
type Allowed = { users: boolean; orders: boolean; calls: boolean };

export type FoundTarget = {
  key: string;
  kind: "user" | "order" | "request";
  label: string;
  to: "/users" | "/orders" | "/calls";
  search: Record<string, string>;
};

// The least a query must be before users are looked up, so one letter does not list everyone.
const foundFrom = 2;
const minute = 60_000;
// listAdminCalls takes at most 31 days; a day less leaves room for the clock between here and the server.
const callDays = 30;
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const crockford = "0123456789abcdefghjkmnpqrstvwxyz";

// When a TypeID of the prefix was made: its 26 base32 characters are a UUID, whose first 48 bits are the UUIDv7's
// milliseconds. Anything else has no time.
export function idTime(id: string, prefix: string): Date | undefined {
  const suffix = id.startsWith(`${prefix}_`) ? id.slice(prefix.length + 1) : "";
  if (!/^[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(suffix)) return undefined;
  const bits = [...suffix].reduce((n, c) => n * 32n + BigInt(crockford.indexOf(c)), 0n);
  return new Date(Number(bits >> 80n));
}

const around = (at: Date) => ({
  since: new Date(at.getTime() - minute).toISOString(),
  until: new Date(at.getTime() + minute).toISOString(),
});

// What to ask the server for a query, within what the session may read.
export function lookups(query: string, allowed: Allowed, now = Date.now()) {
  const q = query.trim().toLowerCase();
  const made = idTime(q, "ord");
  const asked: {
    email?: string;
    order?: { id: string; since: string; until: string };
    request?: string;
    since?: string;
  } = {};
  if (allowed.users && q.length >= foundFrom) asked.email = q;
  if (allowed.orders && made) asked.order = { id: q, ...around(made) };
  if (allowed.calls && requestId.test(q)) {
    asked.request = q;
    // to the minute, so the query's key holds still while the palette is open
    asked.since = new Date(Math.floor(now / minute) * minute - callDays * 86_400_000).toISOString();
  }
  return asked;
}

export function foundTargets(
  query: string,
  found: { users: readonly FoundUser[]; order?: FoundOrder; call?: FoundCall },
  allowed: Allowed,
): FoundTarget[] {
  const asked = lookups(query, allowed);
  const email = asked.email;
  const users = email
    ? found.users
        // The server matched the start of the email; this keeps an answer to an earlier query out of a later one.
        .filter((user) => user.email.toLowerCase().startsWith(email))
        .map((user) => ({
          key: `user:${user.id}`,
          kind: "user" as const,
          label: user.email,
          to: "/users" as const,
          search: { q: user.email, selected: user.id },
        }))
    : [];
  const order = asked.order;
  const orders =
    order && found.order?.id === order.id
      ? [
          {
            key: `order:${order.id}`,
            kind: "order" as const,
            label: order.id,
            to: "/orders" as const,
            search: { since: order.since, until: order.until, selected: order.id },
          },
        ]
      : [];
  const at = found.call?.at;
  const requests =
    asked.request && found.call?.id === asked.request && at
      ? [
          {
            key: `request:${asked.request}`,
            kind: "request" as const,
            label: asked.request,
            to: "/calls" as const,
            search: { request_id: asked.request, ...around(new Date(at)) },
          },
        ]
      : [];
  return [...users, ...orders, ...requests];
}
