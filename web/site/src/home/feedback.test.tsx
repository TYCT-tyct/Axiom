// @vitest-environment jsdom
import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import { FeedbackForm } from "./feedback";

const calls = vi.hoisted(() => ({ order: [] as string[], post: vi.fn(), session: vi.fn() }));
vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: vi.fn(), POST: calls.post },
  setCsrfToken: (token: string) => calls.order.push(`token:${token}`),
}));
vi.mock("@axiom/api/auth", () => ({ consoleAuth: { session: calls.session } }));

let host: HTMLElement;
let root: Root;

beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("axiom.language", "en");
  startI18n("site", { en, zh });
  calls.order.length = 0;
  calls.session.mockResolvedValue({ csrf_token: "tok", level: "full" });
  calls.post.mockImplementation(async () => {
    calls.order.push("post");
    return { response: new Response(null, { status: 202 }) };
  });
  window.history.pushState({}, "", "/models/acme/sonnet?sig=secret#top");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <FeedbackForm ask={{ kind: "data", modelId: "acme/sonnet" }} onClose={() => {}} />
      </I18nextProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function send(words: string) {
  const box = document.querySelector("textarea");
  if (!box) throw new Error("no form");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector<HTMLFormElement>("form")?.requestSubmit());
}

const dialog = () => document.querySelector("dialog")?.textContent ?? "";

it("sends the page's path without its query and takes the session's token first", async () => {
  await send("the price looks wrong");
  expect(calls.order).toEqual(["token:tok", "post"]);
  expect(calls.post).toHaveBeenCalledWith("/api/console/v1/feedback", {
    body: { kind: "data", text: "the price looks wrong", page: "/models/acme/sonnet", model_id: "acme/sonnet" },
  });
});

it("thanks the visitor when the server answers 202 with no body", async () => {
  await send("hello");
  expect(dialog()).toContain(i18next.t("feedback.sent"));
});

it("still sends as a guest when there is no session to read", async () => {
  calls.session.mockRejectedValue(new Error("401"));
  await send("hello");
  expect(calls.order).toEqual(["post"]);
  expect(dialog()).toContain(i18next.t("feedback.sent"));
});

it("says the send failed, keeping the words, when the server refuses", async () => {
  calls.post.mockResolvedValue({ response: new Response(null, { status: 429 }) });
  await send("hello");
  expect(dialog()).toContain(i18next.t("feedback.failed"));
  expect(document.querySelector("textarea")?.value).toBe("hello");
});
