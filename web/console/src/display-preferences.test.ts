// @vitest-environment jsdom
import { createInstance } from "i18next";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const at = new Date("2026-11-06T03:14:00Z");

// The module holds the choices in memory, so each test starts it afresh over its own storage. The format comes from the
// same copy of the ui package the module sets its zone on.
async function load() {
  vi.resetModules();
  const [display, { useFormat }] = await Promise.all([import("./display-preferences"), import("@axiom/ui")]);
  const i18n = createInstance();
  i18n.init({ lng: "en", defaultNS: "common", initAsync: false, resources: { en: { common: {} } } });
  const Time = () => useFormat().dateTimeMinute(at);
  const shown = () => renderToStaticMarkup(createElement(I18nextProvider, { i18n }, createElement(Time)));
  return { ...display, shown };
}

describe("display preferences", { timeout: 30_000 }, () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    delete document.documentElement.dataset.density;
    delete document.documentElement.dataset.pathIcons;
  });

  it("starts from the defaults and drops a stored zone the browser does not know", async () => {
    localStorage.setItem("axiom.console.timeZone", "Mars/Olympus");
    localStorage.setItem("axiom.console.density", "huge");
    const { startDisplayPreferences, shown } = await load();
    startDisplayPreferences();
    expect(document.documentElement.dataset.density).toBe("comfortable");
    expect(document.documentElement.dataset.pathIcons).toBe("on");
    expect(shown()).not.toContain("Mars");
  });

  it("applies a choice at once, keeps it, and restores it on the next start", async () => {
    const first = await load();
    first.chooseDisplay({ timeZone: "Asia/Tokyo", density: "compact", pathIcons: false });
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(document.documentElement.dataset.pathIcons).toBe("off");
    expect(first.shown()).toBe("Nov 6, 2026, 12:14 GMT+9");

    document.documentElement.dataset.density = "comfortable";
    const second = await load();
    second.startDisplayPreferences();
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(document.documentElement.dataset.pathIcons).toBe("off");
    expect(second.shown()).toBe("Nov 6, 2026, 12:14 GMT+9");
    second.chooseDisplay({ timeZone: "" });
    expect(second.shown()).not.toContain("GMT+9");
  });
});
