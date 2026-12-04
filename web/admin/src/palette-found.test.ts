import { expect, it } from "vitest";
import { foundTargets, idTime, lookups } from "./palette-found";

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
