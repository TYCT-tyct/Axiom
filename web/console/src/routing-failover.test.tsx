// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import RoutingPresets from "./pages/routing-presets";
import { render, settle, setUpBoardPages } from "./testing";

// What the mocked console answers for the account's failover setting, and the writes the page sent. The setting moves
// on one version per write; a write that names another version is refused as stale, as the node does.
const api = vi.hoisted(() => ({
  sent: [] as unknown[],
  setting: { fallbacks: true, version: 0 } as { fallbacks: boolean; timeout_seconds?: number; version: number },
  reads: 0,
  manage: true,
  failRead: false,
}));

vi.mock("@axiom/api", async (importOriginal) => {
  const { answer, mockClient } = await import("./testing");
  return mockClient(importOriginal, {
    GET: (path: string) => {
      if (path === "/api/console/v1/routing-presets") {
        return answer(200, { data: [] });
      }
      if (path === "/api/console/v1/routing-failover") {
        api.reads += 1;
        return api.failRead ? answer(503, "unavailable") : answer(200, api.setting);
      }
      return answer(503, "unavailable");
    },
    PUT: (_path: string, options?: { body?: unknown }) => {
      const body = options?.body as { fallbacks: boolean; timeout_seconds: number | null; version: number };
      api.sent.push(body);
      if (body.version !== api.setting.version) {
        return answer(409, "stale_revision");
      }
      api.setting = {
        fallbacks: body.fallbacks,
        ...(body.timeout_seconds === null ? {} : { timeout_seconds: body.timeout_seconds }),
        version: body.version + 1,
      };
      return answer(200, api.setting);
    },
  });
});

vi.mock("@axiom/app", async (importOriginal) => {
  const session = await (await import("./testing")).everyPermission(importOriginal);
  return { ...session, can: (_session: unknown, permission: string) => permission !== "api_keys.manage" || api.manage };
});

setUpBoardPages();

beforeEach(() => {
  api.sent = [];
  api.setting = { fallbacks: true, version: 0 };
  api.reads = 0;
  api.manage = true;
  api.failRead = false;
});

const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>(".qcard.rows .qsw") as HTMLButtonElement;
const timeouts = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>(".qcard.rows .qseg button")];

async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}

// Each control changes its one item at once, sent with the rest of the setting as read and the version it was read at;
// the page then shows what the node saved.
it("saves the switch and the timeout one change at a time, at the version read", async () => {
  const { container } = await render(<RoutingPresets />);
  expect(toggle(container).getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelector(".qcard.rows .qseg")?.getAttribute("data-unset")).toBe("true");
  expect(container.textContent).toContain("routingFailover.unset");

  await click(toggle(container));
  await click(timeouts(container)[1] as HTMLButtonElement);
  expect(api.sent).toEqual([
    { fallbacks: false, timeout_seconds: null, version: 0 },
    { fallbacks: false, timeout_seconds: 8, version: 1 },
  ]);
  expect(toggle(container).getAttribute("aria-pressed")).toBe("false");
  expect(toggle(container).className).not.toContain("on");
  expect(timeouts(container).map((button) => button.className)).toEqual(["", "on", ""]);
  expect(container.querySelector(".qcard.rows .qseg")?.getAttribute("data-unset")).toBe("false");
  expect(container.querySelector("[role=status]")?.textContent).toBe("routingFailover.saved");
});

// A change made elsewhere since the page read is not overwritten: the write is refused, the page reads the setting
// again and asks for the change once more, and the next press goes at the new version.
it("reads the setting again after a stale write and does not overwrite it", async () => {
  const { container } = await render(<RoutingPresets />);
  api.setting = { fallbacks: true, timeout_seconds: 15, version: 4 }; // another tab's change
  await click(timeouts(container)[0] as HTMLButtonElement);
  expect(api.sent).toEqual([{ fallbacks: true, timeout_seconds: 5, version: 0 }]);
  expect(container.querySelector("[role=status]")?.textContent).toBe("routingFailover.stale");
  expect(timeouts(container).map((button) => button.className)).toEqual(["", "", "on"]);
  await click(timeouts(container)[0] as HTMLButtonElement);
  expect(api.sent.at(-1)).toEqual({ fallbacks: true, timeout_seconds: 5, version: 4 });
});

// Someone who may only see keys sees the setting but cannot change it; a read that failed offers a retry and locks the
// controls rather than guess the setting.
it.each([
  ["no permission to change keys", { manage: false, failRead: false }],
  ["a failed read", { manage: true, failRead: true }],
])("locks the controls with %s", async (_name, state) => {
  Object.assign(api, state);
  const { container } = await render(<RoutingPresets />);
  expect(toggle(container).disabled).toBe(true);
  expect(timeouts(container).every((button) => button.disabled)).toBe(true);
  await click(toggle(container));
  expect(api.sent).toEqual([]);
  expect(container.textContent?.includes("routingFailover.failed")).toBe(state.failRead);
});

// The sort cards are drawn but 「待定」: disabled, with no made-up figures.
it("marks the sort cards as coming and draws no figures", async () => {
  const { container } = await render(<RoutingPresets />);
  const cards = [...container.querySelectorAll<HTMLButtonElement>(".qstrc .qstr")];
  expect(cards).toHaveLength(3);
  expect(cards.every((card) => card.disabled)).toBe(true);
  expect(container.querySelector(".qstrc em")).toBeNull();
  expect(container.querySelector(".qstrc .qtag")?.textContent).toBe("routingFailover.pending");
  expect(container.querySelector(".rtc")).toBeNull();
});
