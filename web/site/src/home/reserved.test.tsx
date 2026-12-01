// @vitest-environment jsdom
import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import { Reserved, type ReservedKind } from "./reserved";

const request = vi.hoisted(() => vi.fn());
vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: request },
}));

const terms = (version: number, locale: "zh" | "en", body: string) => ({ kind: "terms", version, locale, body });

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  localStorage.setItem("axiom.language", "en");
  startI18n("site", { en, zh });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  request.mockReset();
  vi.unstubAllGlobals();
});

async function mount(kind: ReservedKind, documents: unknown[]) {
  // nobody is signed in (the session answers 401): the bar shows the ways in
  request.mockImplementation(async (path: string) =>
    path.endsWith("/session")
      ? { data: undefined, response: new Response(null, { status: 401 }) }
      : { data: path.endsWith("/legal") ? { documents } : {}, response: new Response() },
  );
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <Reserved kind={kind} />
      </I18nextProvider>,
    ),
  );
}

it.each([
  ["docs", [terms(1, "en", "# Terms\n\nBody.")], "Docs"],
  ["terms", [], "Terms of service"],
  ["privacy", [terms(1, "en", "# Terms\n\nBody.")], "Privacy policy"],
] as [ReservedKind, unknown[], string][])(
  "%s shows the reserved state when it has nothing to show",
  async (kind, documents, title) => {
    await mount(kind, documents);
    expect(host.querySelector("main")?.textContent).toContain(title);
    expect(host.querySelector("main")?.textContent).toContain("Coming soon");
  },
);

it("shows the newest published document of the kind in the reader's language, with its version", async () => {
  await mount("terms", [
    terms(2, "zh", "# 条款\n\n第二版正文。"),
    terms(2, "en", "# Terms\n\nSecond body."),
    terms(1, "en", "Old body."),
  ]);
  const text = host.querySelector("main")?.textContent ?? "";
  expect(text).toContain("Second body.");
  expect(text).toContain("Version 2");
  expect(text).not.toContain("Old body.");
  expect(text).not.toContain("Coming soon");
});
