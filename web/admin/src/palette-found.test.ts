import { expect, it } from "vitest";
import { foundTargets } from "./palette-found";

const user = { id: "user_01jabcdefghjkmnpqrstvwxyz0", email: "lin@example.com" };
const order = { id: "ord_01jabcdefghjkmnpqrstvwxyz0", trade_no: "EP20261204001" };
const other = { id: "ord_01jzzzzzzzzzzzzzzzzzzzzzzz", trade_no: "EP20261204777" };
const request = "0f8e6c2a-1b3d-4e5f-8a9b-0c1d2e3f4a5b";
const may = { users: true, orders: true, calls: true };

// What the palette's found section lists for a query: the users the server found by the start of their email, the
// loaded orders whose number or channel number holds the query, and a request ID typed whole.
it.each([
  { name: "a short query finds nothing", query: "l", allowed: may, want: [] },
  { name: "the users the server found", query: "lin", allowed: may, want: ["user:lin@example.com"] },
  { name: "an order by part of its number", query: "ord_01jab", allowed: may, want: [`order:${order.id}`] },
  { name: "an order by its channel's number", query: "ep20261204777", allowed: may, want: [`order:${other.id}`] },
  { name: "a request ID typed whole", query: ` ${request.toUpperCase()} `, allowed: may, want: [`request:${request}`] },
  { name: "part of a request ID is not one", query: request.slice(0, 18), allowed: may, want: [] },
  { name: "no request without usage records", query: request, allowed: { ...may, calls: false }, want: [] },
  {
    name: "nothing the session may not read",
    query: "ep2026",
    allowed: { users: false, orders: false, calls: false },
    want: [],
  },
])("$name", ({ query, allowed, want }) => {
  const targets = foundTargets(query, { users: [user], orders: [order, other] }, allowed);
  expect(targets.map((target) => `${target.kind}:${target.label}`)).toEqual(want);
});

it("sends each to the page that opens it", () => {
  const [found] = foundTargets("lin", { users: [user], orders: [] }, may);
  expect(found).toMatchObject({ to: "/users", search: { q: user.email, selected: user.id } });
  const [byOrder] = foundTargets("ord_01jab", { users: [], orders: [order] }, may);
  expect(byOrder).toMatchObject({ to: "/orders", search: { selected: order.id } });
  const [byRequest] = foundTargets(request, { users: [], orders: [] }, may);
  expect(byRequest).toMatchObject({ to: "/calls", search: { request_id: request } });
});
