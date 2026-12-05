// @vitest-environment jsdom
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { expect, it } from "vitest";
import zh from "../locales/zh";
import { ActionButton } from "./action-button";
import { StatusDot, successTone } from "./status-dot";
import { Reminder, reminders } from "./tag";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createInstance();
await i18n.init({ lng: "zh", defaultNS: "common", resources: { zh: { common: zh } } });

function draw(node: React.ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
  return {
    host,
    done: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

// The design's 成功率: under 99% is yellow, under 97% red; 97% and 99% themselves are not under.
it.each([
  [1, "ok"],
  [0.99, "ok"],
  [0.9899, "warn"],
  [0.97, "warn"],
  [1 - 0.03, "warn"],
  [0.9699, "bad"],
  [0, "bad"],
] as const)("a success rate of %s reads %s", (rate, tone) => {
  expect(successTone(rate)).toBe(tone);
});

const failed = "失败";
const pause = "暂停";

it("draws a state as a dot in its colour and the words, the dot hidden from a screen reader", () => {
  const { host, done } = draw(<StatusDot tone="bad">{failed}</StatusDot>);
  const dot = host.querySelector("i");
  expect(host.textContent).toBe("失败");
  expect(dot?.getAttribute("aria-hidden")).toBe("true");
  expect(dot?.className).toMatch(/bad/);
  done();
});

// The eight reminders the design keeps as tags, each with its own words and colour.
it.each([
  ["disabled", "已停用", "neutral"],
  ["lowBalance", "余额偏低", "warn"],
  ["new", "新出现", "accent"],
  ["unsaved", "没保存", "warn"],
  ["belowFloor", "低于底价", "bad"],
  ["aboveSale", "比售价高", "bad"],
  ["platformDefault", "平台默认", "accent"],
  ["default", "默认", "accent"],
] as const)("the reminder %s says %s in %s", (kind, words, tone) => {
  expect(reminders[kind]).toBe(tone);
  const { host, done } = draw(<Reminder kind={kind} />);
  expect(host.textContent).toBe(words);
  expect(host.firstElementChild?.className).toMatch(new RegExp(tone));
  done();
});

it("keeps a button the role may not press greyed, saying why, and its press does nothing", () => {
  let pressed = 0;
  const { host, done } = draw(
    <ActionButton deniedReason="只读角色不能修改" onClick={() => pressed++}>
      {pause}
    </ActionButton>,
  );
  const button = host.querySelector("button");
  expect(button?.disabled).toBe(true);
  act(() => button?.click());
  expect(pressed).toBe(0);
  const trigger = host.querySelector<HTMLElement>("[tabindex='0']");
  act(() => trigger?.focus());
  expect(host.querySelector('[role="tooltip"]')?.textContent).toBe("只读角色不能修改");
  done();
});

const go = "打开审批";

it("keeps a link the role may not follow from being followed, by pointer or keyboard, and says why", () => {
  const { host, done } = draw(
    <ActionButton asChild deniedReason="只读角色不能修改">
      <a href="/approvals">{go}</a>
    </ActionButton>,
  );
  expect(host.querySelector("a")).toBeNull();
  const button = host.querySelector("button");
  expect(button?.textContent).toBe("打开审批");
  expect(button?.disabled).toBe(true);
  act(() => host.querySelector<HTMLElement>("[tabindex='0']")?.focus());
  expect(host.querySelector('[role="tooltip"]')?.textContent).toBe("只读角色不能修改");
  done();
});
