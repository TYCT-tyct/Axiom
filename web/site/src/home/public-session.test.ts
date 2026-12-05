// @vitest-environment jsdom
import { ApiError, type Schemas } from "@axiom/api";
import { describe, expect, it, vi } from "vitest";
import { confirmGuest, visitorOf } from "./public-session";

const read = vi.hoisted(() => vi.fn());
vi.mock("@axiom/api/auth", () => ({ consoleAuth: { session: read } }));

const session = (level: string) => ({ level, user: { email: "lin@example.com" } }) as unknown as Schemas["Session"];
const signOut = () => {};

// Only a read the server answered 401 makes a confirmed guest: anything else unknown is a guest the bar may serve (the
// ways in) but not one to say things to, such as the browser's language bubble.
describe("who the session read found", () => {
  it.each([
    { name: "a session", read: { session: session("full") }, want: "member" },
    { name: "the server says there is none (401)", read: { error: new ApiError(401, null) }, want: "guest:true" },
    { name: "the server failed (500)", read: { error: new ApiError(500, null) }, want: "guest:false" },
    { name: "the network failed", read: { error: new TypeError("fetch failed") }, want: "guest:false" },
    { name: "a sign-in waiting for its second step", read: { session: session("pending_mfa") }, want: "guest:false" },
  ])("$name", ({ read, want }) => {
    const visitor = visitorOf(read, signOut);
    expect(visitor.status === "guest" ? `guest:${visitor.confirmed}` : visitor.status).toBe(want);
  });

  it("is pending until the read has answered", () => {
    expect(visitorOf(undefined, signOut).status).toBe("pending");
  });
});

// The home page's check, read when its bubble is due: only a 401 makes a guest the server confirmed.
describe("the home page's guest check", () => {
  it.each([
    { name: "a 401 confirms a guest", answer: () => Promise.reject(new ApiError(401, null)), want: true },
    { name: "a 500 confirms nothing", answer: () => Promise.reject(new ApiError(500, null)), want: false },
    { name: "the network failing confirms nothing", answer: () => Promise.reject(new TypeError("fetch")), want: false },
    { name: "a session is no guest", answer: () => Promise.resolve(session("full")), want: false },
  ])("$name", async ({ answer, want }) => {
    read.mockReset().mockImplementation(answer);
    expect(await confirmGuest(new AbortController().signal)).toBe(want);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
