// What ⌘K finds beyond the pages and settings (the design's 能搜页面、用户、订单、请求 ID): users by the start of their
// email, which the server looks up; orders by their number or the payment channel's number, among the site's newest
// page of orders, which is also the page the orders tab opens on; and a request by its whole ID, which the usage
// records look up. Each leads to the page that opens it, and only what the session may read is offered.

export type FoundUser = { id: string; email: string };
export type FoundOrder = { id?: string; trade_no?: string };

export type FoundTarget = {
  key: string;
  kind: "user" | "order" | "request";
  label: string;
  to: "/users" | "/orders" | "/calls";
  search: Record<string, string>;
};

// The least a query must be before the users and the orders are looked up, so one letter does not list everyone.
export const foundFrom = 2;

const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function foundTargets(
  query: string,
  found: { users: readonly FoundUser[]; orders: readonly FoundOrder[] },
  allowed: { users: boolean; orders: boolean; calls: boolean },
): FoundTarget[] {
  const q = query.trim().toLowerCase();
  if (q.length < foundFrom) return [];
  const users = allowed.users
    ? found.users
        // The server matched the start of the email; this keeps an answer to an earlier query out of a later one.
        .filter((user) => user.email.toLowerCase().startsWith(q))
        .map((user) => ({
          key: `user:${user.id}`,
          kind: "user" as const,
          label: user.email,
          to: "/users" as const,
          search: { q: user.email, selected: user.id },
        }))
    : [];
  const orders = allowed.orders
    ? found.orders.flatMap((order) =>
        order.id && [order.id, order.trade_no].some((value) => value?.toLowerCase().includes(q))
          ? [
              {
                key: `order:${order.id}`,
                kind: "order" as const,
                label: order.id,
                to: "/orders" as const,
                search: { selected: order.id },
              },
            ]
          : [],
      )
    : [];
  const requests =
    allowed.calls && requestId.test(q)
      ? [{ key: `request:${q}`, kind: "request" as const, label: q, to: "/calls" as const, search: { request_id: q } }]
      : [];
  return [...users, ...orders, ...requests];
}
