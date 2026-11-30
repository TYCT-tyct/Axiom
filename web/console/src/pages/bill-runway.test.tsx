// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answer, render, settle } from "../testing";
import BalancePage from "./balance";
import {
  balance,
  buttonWithText as btn,
  getMock,
  quote,
  setFieldValue as setValue,
  toggleDesktop,
  usd,
} from "./bill-testing";

vi.mock("@axiom/api", async (original) => (await import("./bill-testing")).apiMock(original));
vi.mock("@axiom/app", async (original) => (await import("./bill-testing")).appMock(original));
vi.mock("@tanstack/react-router", async (original) => (await import("./bill-testing")).routerMock(original));

afterEach(() => vi.restoreAllMocks());

describe("balance runway", () => {
  it.each([true, false])(
    "shows matching hero and top-up estimates and updates the preview (desktop=%s)",
    async (desktop) => {
      toggleDesktop(desktop);
      vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 9, 24, 12).getTime());
      getMock.mockImplementation((path) => {
        if (path === "/api/console/v1/balance") return answer(200, balance("30000000000", "3000000000"));
        if (path === "/api/console/v1/statement/daily") {
          return answer(200, {
            data: [
              { day: "2026-10-24", spent: usd("35000000000") },
              { day: "2026-10-23", spent: usd("7000000000") },
              { day: "2026-10-16", spent: usd("35000000000") },
            ],
          });
        }
        return answer(200, { data: [quote("alipay", "20000", "1000")] });
      });
      const { container } = await render(<BalancePage />);
      await vi.waitFor(async () => {
        await settle();
        expect(container.querySelector(".qhl p")?.textContent ?? "").toContain("Nov 20");
      });
      expect(container.querySelector<HTMLElement>(".qrun .rwb i")?.style.width).toBeTruthy();

      await act(async () => btn(container, "$10").click());
      await vi.waitFor(async () => {
        await settle();
        expect(container.querySelector(".pynd")?.textContent ?? "").toContain("Nov 30");
        expect(container.textContent).toContain("statement.bill.topUpModal.feeLine");
      });
      const addedBar = container.querySelector<HTMLElement>(".pybar .b");
      expect(Number.parseFloat(addedBar?.style.width ?? "")).toBeCloseTo(22.22);
      const amount = container.querySelector<HTMLInputElement>("dialog input");
      if (!amount) throw new Error("Missing amount input");
      await act(async () => setValue(amount, "25"));
      expect(container.querySelector(".pynd")?.textContent).toContain("Dec 15");
      expect(Number.parseFloat(addedBar?.style.width ?? "")).toBeCloseTo(41.35);
      await act(async () => setValue(amount, "-1"));
      expect(container.querySelector(".pybar")).toBeNull();
    },
  );

  it.each([200, 404])("omits the forecast without spend history (daily status=%s)", async (status) => {
    getMock.mockImplementation((path) => {
      if (path === "/api/console/v1/balance") return answer(200, balance("30000000000"));
      if (path === "/api/console/v1/statement/daily") return answer(status, { data: [] });
      return answer(200, { data: [] });
    });
    const { container } = await render(<BalancePage />);
    expect(getMock).toHaveBeenCalledWith("/api/console/v1/statement/daily", expect.anything());
    expect(container.querySelector(".qrun")).toBeNull();
    await act(async () => btn(container, "$10").click());
    await settle();
    expect(container.querySelector(".pybar")).toBeNull();
    expect(container.querySelector(".pynb")?.textContent).toContain("40");
  });
});
