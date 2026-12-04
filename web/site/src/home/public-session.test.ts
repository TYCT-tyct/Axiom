// @vitest-environment jsdom
import { ApiError, type Schemas } from "@axiom/api";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { useConfirmedGuest, visitorOf } from "./public-session";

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

// The home page reads the session only for the browser's language bubble, and only when it has something to offer.
describe("the home page's guest check", () => {
  it.each([
    { name: "asks nothing while there is nothing to offer", active: false, status: 401, asked: false, want: false },
    { name: "a 401 confirms a guest", active: true, status: 401, asked: true, want: true },
    { name: "a 500 confirms nothing", active: true, status: 500, asked: true, want: false },
  ])("$name", async ({ active, status, asked, want }) => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    read.mockReset().mockRejectedValue(new ApiError(status, null));
    let confirmed: boolean | undefined;
    const Probe = () => {
      confirmed = useConfirmedGuest(active);
      return null;
    };
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    expect(read.mock.calls.length > 0).toBe(asked);
    expect(confirmed).toBe(want);
    act(() => root.unmount());
  });
});
