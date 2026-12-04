import { expect, it } from "vitest";
import { fetchesMore } from "./every-page";
import { foundTargets, idTime, lookups, pagedOrder } from "./palette-found";

const user = { id: "user_01jabcdefghjkmnpqrstvwxyz0", email: "lin@example.com" };
// The TypeID specification's example: 01h455vb4pex5vsknk084sn02q is the UUIDv7 01890a5d-ac96-774b-bcce-b302099a8057,
// made at 0x01890a5dac96 ms, 2023-06-30T03:34:18.518Z.
const orderId = "ord_01h455vb4pex5vsknk084sn02q";
const order = { id: orderId };
const request = "0f8e6c2a-1b3d-4e5f-8a9b-0c1d2e3f4a5b";
const call = { id: request, at: "2026-11-30T08:15:30Z" };
const may = { users: true, orders: true, calls: true };
const none = { users: [] };

it("reads when an ID was made from its TypeID, and nothing from what is not one", () => {
  expect(idTime(orderId, "ord")?.toISOString()).toBe("2023-06-30T03:34:18.518Z");
  expect(idTime("ord_01h455vb4pex5vsknk084sn02", "ord")).toBeUndefined();
  expect(idTime(orderId, "acct")).toBeUndefined();
});

// What the palette asks the server for a query: a user's email by its start, an order by its whole number in the
// minute around when it was made, and a request by its whole ID over the usage records' longest window.
it.each([
  { query: "l", want: {} },
  { query: "lin", want: { email: "lin" } },
  { query: ` ${orderId.toUpperCase()} `, want: { email: orderId, order: orderId } },
  { query: request, want: { email: request, request } },
  { query: request.slice(0, 18), want: { email: request.slice(0, 18) } },
])("asks for $query", ({ query, want }) => {
  const asked = lookups(query, may);
  expect({ email: asked.email, order: asked.order?.id, request: asked.request }).toEqual({
    email: undefined,
    order: undefined,
    request: undefined,
    ...want,
  });
});

it("asks only for what the session may read", () => {
  expect(lookups(request, { users: false, orders: false, calls: false })).toEqual({});
});

it("asks for an order in the minute around when its number was made", () => {
  expect(lookups(orderId, may).order).toEqual({
    id: orderId,
    since: "2023-06-30T03:33:18.518Z",
    until: "2023-06-30T03:35:18.518Z",
  });
});

// What the palette lists from what the server found, each sent to the page that opens it with nothing else in the
// address, so a filter left on that page cannot hide it.
it.each([
  { name: "a short query finds nothing", query: "l", found: { users: [user] }, want: [] },
  { name: "a user by the start of their email", query: "lin", found: { users: [user] }, want: [`user:${user.email}`] },
  { name: "not a user an earlier query found", query: "ma", found: { users: [user] }, want: [] },
  {
    name: "an order the server found by its number",
    query: orderId,
    found: { ...none, order },
    want: [`order:${orderId}`],
  },
  { name: "not an order the server did not find", query: orderId, found: none, want: [] },
  { name: "a request the server found", query: request, found: { ...none, call }, want: [`request:${request}`] },
  { name: "not a request the server did not find", query: request, found: none, want: [] },
])("$name", ({ query, found, want }) => {
  expect(foundTargets(query, found, may).map((target) => `${target.kind}:${target.label}`)).toEqual(want);
});

it("sends each to the page that opens it, with only what opens it", () => {
  const [byUser] = foundTargets("lin", { users: [user] }, may);
  expect(byUser).toMatchObject({ to: "/users" });
  expect(byUser?.search).toEqual({ q: user.email, selected: user.id });
  const [byOrder] = foundTargets(orderId, { ...none, order }, may);
  expect(byOrder).toMatchObject({ to: "/orders" });
  expect(byOrder?.search).toEqual({
    since: "2023-06-30T03:33:18.518Z",
    until: "2023-06-30T03:35:18.518Z",
    selected: orderId,
  });
  const [byRequest] = foundTargets(request, { ...none, call }, may);
  expect(byRequest).toMatchObject({ to: "/calls" });
  expect(byRequest?.search).toEqual({
    request_id: request,
    since: "2026-11-30T08:14:30.000Z",
    until: "2026-11-30T08:16:30.000Z",
  });
});

// Fragments of an order's number or of the payment channel's number are matched among the site's newest orders, the
// orders tab's first page, which opens them.
const recent = [
  { id: "ord_01jabcdefghjkmnpqrstvwxyz0", trade_no: "EP20261204001" },
  { id: "ord_01jzzzzzzzzzzzzzzzzzzzzzzz", trade_no: "EP20261204777" },
];

it.each([
  { name: "part of an order's number", query: "ord_01jab", want: [`order:${recent[0]?.id}`] },
  { name: "the channel's number", query: "ep20261204777", want: [`order:${recent[1]?.id}`] },
  { name: "nothing an order does not hold", query: "ep999", want: [] },
])("finds among the newest orders $name", ({ query, want }) => {
  expect(lookups(query, may).recent).toBe(true);
  const targets = foundTargets(query, { ...none, recent }, may);
  expect(targets.map((target) => `${target.kind}:${target.label}`)).toEqual(want);
  if (want.length) expect(targets[0]?.search).toEqual({ selected: targets[0]?.label });
});

// An order asked for by its whole number is looked for page by page through the orders of its minute, ten at most.
const page = (from: number, size = 50) => ({
  data: Array.from({ length: size }, (_, i) => ({
    id: `ord_00000000000000000000${String(from + i).padStart(6, "0")}`,
  })),
});

it.each([
  { name: "found on the first page", pages: [{ data: [order] }], next: true, want: { found: true, more: false } },
  { name: "not among the first 50 of 51", pages: [page(0)], next: true, want: { found: false, more: true } },
  { name: "found as the 51st", pages: [page(0), { data: [order] }], next: false, want: { found: true, more: false } },
  { name: "the minute runs out", pages: [page(0), page(50, 1)], next: false, want: { found: false, more: false } },
  {
    name: "ten pages read without it",
    pages: Array.from({ length: 10 }, (_, i) => page(i * 50)),
    next: true,
    want: { found: false, more: false },
  },
])("pages through the minute's orders: $name", ({ pages, next, want }) => {
  const sought = pagedOrder(pages, orderId, next);
  expect({ found: sought.order?.id === orderId, more: sought.more }).toEqual(want);
});

// With no order asked for, the palette's minute query has the orders tab's own key, whose pages it must not read on.
it("reads no further page while no order is sought", () => {
  expect(pagedOrder([page(0)], "", true).more).toBe(false);
});

it.each([
  [true, false, false, true],
  [true, true, false, false],
  [true, false, true, false],
  [false, false, false, false],
])(
  "asks for the next page only while it may hold the order and the last did not fail (%s, %s, %s)",
  (more, fetching, failed, want) => {
    expect(fetchesMore(more, fetching, failed)).toBe(want);
  },
);
