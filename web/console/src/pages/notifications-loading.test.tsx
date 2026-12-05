// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { answer, everyPermission, mockClient, render, setUpBoardPages } from "../testing";
import Notifications from "./notifications";

// The preferences answer when the test says so; the site, at once.
let answerPreferences: () => void = () => {};
vi.mock("@axiom/api", async (importOriginal) =>
  mockClient(importOriginal, {
    GET: (path: string) =>
      path === "/api/console/v1/notification-preferences"
        ? new Promise((resolve) => {
            answerPreferences = () =>
              resolve(answer(200, { low_balance: true, top_up: false, threshold: "5000000000", language: "en" }));
          })
        : answer(200, { name: "Axiom", currency: "USD" }),
  }),
);
vi.mock("@axiom/app", async (importOriginal) => everyPermission(importOriginal));

setUpBoardPages();

const cards = (root: ParentNode) =>
  [...root.querySelectorAll(".qcard")].map((card) => card.querySelector("h2, h3")?.textContent);

// While the preferences are read, the page is its own cards in the loading look, hidden from assistive technology and
// inert; then the same cards with the answer in them. When it comes and how long it stays is use-loading-timing's test.
it("draws its own cards while the preferences are read, then the same cards with them", async () => {
  const { container } = await render(<Notifications />);
  await vi.waitFor(() => expect(container.querySelector("[data-loading]")).not.toBeNull());
  const skeleton = container.querySelector("[data-loading]");
  expect(skeleton?.getAttribute("aria-hidden")).toBe("true");
  expect(skeleton?.hasAttribute("inert")).toBe(true);
  const loading = cards(container);
  expect(loading.length).toBeGreaterThan(1);

  await act(async () => answerPreferences());
  await vi.waitFor(() => expect(container.querySelector("[data-loading]")).toBeNull());
  expect(cards(container)).toEqual(loading);
});

const switches = (root: ParentNode) => root.querySelectorAll(".qnt:not(.hd)").length;

// A node that predates the newer switches answers with three; the next visit's loading look has those three rows, not
// every switch a node can have, so nothing below them jumps when the answer comes.
it("draws as many switches while it reads as the node answered last time", async () => {
  localStorage.clear();
  const first = await render(<Notifications />);
  await act(async () => answerPreferences());
  await vi.waitFor(() => {
    expect(first.container.querySelector("[data-loading]")).toBeNull();
    expect(switches(first.container)).toBeGreaterThan(0);
  });
  const loaded = switches(first.container);
  expect(loaded).toBe(3);

  const second = await render(<Notifications />);
  await vi.waitFor(() => expect(second.container.querySelector("[data-loading]")).not.toBeNull());
  expect(switches(second.container)).toBe(loaded);
});

// Before the page has seen any answer it draws the three switches every node has, not the newer ones too: an older node
// is then not met by rows that vanish.
it("draws only the switches every node has on a first visit", async () => {
  localStorage.clear();
  const { container } = await render(<Notifications />);
  await vi.waitFor(() => expect(container.querySelector("[data-loading]")).not.toBeNull());
  expect(switches(container)).toBe(3);
});
