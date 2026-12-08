// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ApiError } from "@axiom/api";
import { act, type ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ChangeDialog } from "./change";
import zh from "./locales/zh";
import { renderInDom, typeInto } from "./test-dom";
import { Toasts } from "./toasts";

// Whether the platform asks for a reason (session.reason_required); the tests that are not about it leave it on.
const platform = vi.hoisted(() => ({ reasonRequired: true, confirmByName: false }));

vi.mock("@axiom/app", async (original) => ({
  ...(await original<typeof import("@axiom/app")>()),
  useSession: () => ({
    user: { id: "operator" },
    account: "site",
    reason_required: platform.reasonRequired,
    confirm_by_name: platform.confirmByName,
  }),
  useErrors: () => ({
    message: () => "The change was refused",
    field: (error: unknown, name: string) =>
      error instanceof ApiError && error.fields.some((field) => field.pointer === name)
        ? "Check the reason"
        : undefined,
  }),
}));

const parts = () => {
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  return {
    dialog,
    reason: dialog.querySelector("textarea") as HTMLTextAreaElement,
    submit: dialog.querySelector("button[type=submit]") as HTMLButtonElement,
  };
};

const mounted: (() => Promise<void>)[] = [];
afterEach(async () => {
  platform.reasonRequired = true;
  platform.confirmByName = false;
  for (const unmount of mounted.splice(0)) await unmount();
});

it("with the platform asking for a reason, the box says so and nothing is sent without one", async () => {
  const send = vi.fn().mockResolvedValue({ data: "Changed", replayed: false });
  const { unmount } = await renderInDom(
    <ChangeDialog
      title="Edit"
      operation="change-required"
      action="Save"
      read={() => null}
      send={send}
      done={(result: string) => result}
      onClose={vi.fn()}
    />,
  );
  mounted.push(unmount);
  const { dialog, reason, submit } = parts();
  expect(dialog.querySelector("label")?.textContent).toBe("Reason (required)");
  expect(dialog.textContent).not.toContain("The audit log will record");
  await act(async () => submit.click());
  expect(send).not.toHaveBeenCalled();
  expect(dialog.querySelector("[role=alert]")?.textContent).toBe("Enter a reason.");
  await typeInto(reason, "My own");
  await act(async () => submit.click());
  expect(send.mock.calls[0]?.[1].reason).toBe("My own");
});

// open renders a change that the platform does not ask a reason for.
async function open(props: Partial<ComponentProps<typeof ChangeDialog<null, string>>> = {}) {
  platform.reasonRequired = false;
  const send = vi.fn().mockResolvedValue({ data: "Changed", replayed: false });
  const { unmount } = await renderInDom(
    <ChangeDialog
      title="Edit"
      operation="change-optional"
      action="Save"
      diff={[{ label: "Who can sign up", before: "Invite code only", after: "Open" }]}
      read={() => null}
      send={send}
      done={(result: string) => result}
      onClose={vi.fn()}
      {...props}
    />,
  );
  mounted.push(unmount);
  return { send, ...parts() };
}
const sentReason = (send: ReturnType<typeof vi.fn>) => send.mock.calls[0]?.[1].reason;
const press = async (dialog: HTMLElement, name: string) =>
  act(async () => [...dialog.querySelectorAll("button")].find((button) => button.textContent === name)?.click());

// A removal's name is typed only on a platform that asks for names; a word the change itself asks for, always.
it.each([
  ["a removal's name, names not asked", { confirmName: "North" }, false, false],
  ["a removal's name, names asked", { confirmName: "North" }, true, true],
  ["a word the change asks for", { confirm: "STOP" }, false, true],
])("%s", async (_, props, confirmByName, asked) => {
  platform.confirmByName = confirmByName;
  const { send, dialog, submit } = await open({ ...props, danger: true });
  expect(dialog.querySelector("input[name=confirm]") !== null).toBe(asked);
  await act(async () => submit.click());
  expect(send.mock.calls.length).toBe(asked ? 0 : 1);
  if (asked)
    expect(dialog.querySelector("[role=alert]")?.textContent).toBe(
      "What you typed doesn’t match the thing you are changing.",
    );
});

it("writes the reason itself when the person writes none: the title and what changes, shown before it is sent", async () => {
  const { send, dialog, submit } = await open();
  const auto = "Edit: Who can sign up";
  expect(dialog.textContent).toContain(`The audit log will record${auto}`);
  expect(dialog.querySelector("textarea")).toBeNull();
  await act(async () => submit.click());
  expect(sentReason(send)).toBe(auto);
});

it("lets the person rewrite it: the box opens with the sentence, what is typed is sent, and an emptied box falls back", async () => {
  const { send, dialog, submit } = await open();
  await press(dialog, "Rewrite");
  const reason = dialog.querySelector("textarea") as HTMLTextAreaElement;
  expect(reason.value).toBe("Edit: Who can sign up");
  expect(dialog.querySelector("label")?.textContent).toBe("Reason (optional)");
  await typeInto(reason, "My own");
  await act(async () => submit.click());
  expect(sentReason(send)).toBe("My own");
});

it.each([
  { name: "an emptied box", typed: "   ", sent: "Edit: Who can sign up" },
  { name: "a typed reason", typed: " Because ", sent: "Because" },
])("a risky change shows its risk line and the box, and sends $name as $sent", async ({ typed, sent }) => {
  const { send, dialog, reason, submit } = await open({ risk: "money" });
  expect(dialog.textContent).toContain("This touches money.");
  expect(reason).not.toBeNull();
  expect(dialog.textContent).toContain("If you leave this empty, the audit log records: Edit: Who can sign up");
  await typeInto(reason, typed);
  await act(async () => submit.click());
  expect(sentReason(send)).toBe(sent);
});

it("a change of no risk says none", async () => {
  expect((await open()).dialog.textContent).not.toContain("Say why");
});

it("a kind of change the design calls risky says so without the page's help", async () => {
  const { dialog } = await open({ operation: "credit-grant:acc" });
  expect(dialog.textContent).toContain("This touches money.");
});

it("a risk line also shows when the platform asks for a reason, and the reason is then typed", async () => {
  platform.reasonRequired = true;
  const { unmount } = await renderInDom(
    <ChangeDialog
      title="Remove"
      operation="change-gone"
      action="Remove"
      danger
      read={() => null}
      send={vi.fn()}
      done={() => ""}
      onClose={vi.fn()}
    />,
  );
  mounted.push(unmount);
  expect(parts().dialog.textContent).toContain("This stops or deletes something.");
  expect(parts().dialog.textContent).not.toContain("If you leave this empty");
});

it.each([
  {
    name: "the page's own sentence",
    props: { autoReason: "Gave 5 credits to a@b.c" },
    auto: "Gave 5 credits to a@b.c",
  },
  { name: "only the title without a diff", props: { diff: undefined }, auto: "Edit" },
  {
    name: "three rows and the count",
    props: {
      diff: [1, 2, 3, 4].map((n) => ({ label: `L${n}`, before: `b${n}`, after: `a${n}` })),
    },
    auto: "Edit: L1; L2; L3, 4 in all",
  },
  {
    name: "names only, never a value: a help link with a token in it stays out of the log",
    props: {
      diff: [
        {
          label: "Docs URL",
          before: "https://docs.example/?token=old-secret",
          after: "https://docs.example/?token=new-secret",
        },
        { label: "Logo", before: <b />, after: <i /> },
      ],
    },
    auto: "Edit: Docs URL; Logo",
  },
])("the automatic reason is $name", async ({ props, auto }) => {
  const { send, submit } = await open(props);
  await act(async () => submit.click());
  expect(sentReason(send)).toBe(auto);
});

// The longest reason api/admin.yaml takes: Reason's maxLength.
const api = readFileSync(resolve(__dirname, "../../../api/admin.yaml"), "utf8");
const apiReasonMax = Number(/\n {4}Reason:\n {6}type: string\n {6}maxLength: (\d+)/.exec(api)?.[1]);

it("never sends more than the API takes: an automatic reason is cut from the tail, by characters", async () => {
  expect(apiReasonMax).toBe(1000);
  const long = `${"a".repeat(apiReasonMax - 1)}😀tail`;
  const { send, submit } = await open({ autoReason: long });
  await act(async () => submit.click());
  expect([...sentReason(send)]).toHaveLength(apiReasonMax);
  expect(sentReason(send).endsWith("😀")).toBe(true);
});

it("keeps an undo's reason, with its prefix, to the API's length too", async () => {
  const undo = vi.fn().mockResolvedValue(undefined);
  await suspend(undo, { written: "b".repeat(apiReasonMax) });
  const reason: string = undo.mock.calls[0]?.[1].reason;
  expect(reason).toHaveLength(apiReasonMax);
  expect(reason.startsWith("Undo: bbb")).toBe(true);
});

it("keeps the entered reason after the server rejects it and submits the corrected value", async () => {
  const refusal = new ApiError(422, null, {
    body: { error: { code: "invalid_request", fields: [{ pointer: "reason", code: "invalid" }] } },
  });
  const send = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValueOnce({ data: "Changed", replayed: false });
  const { unmount } = await renderInDom(
    <ChangeDialog
      title="Edit"
      operation="change-test"
      action="Save"
      read={() => null}
      send={send}
      done={(result: string) => result}
      onClose={vi.fn()}
    />,
  );
  mounted.push(unmount);
  const { reason, submit } = parts();
  await typeInto(reason, "Original");
  await act(async () => submit.click());
  await vi.waitFor(() => expect(reason.getAttribute("aria-invalid")).toBe("true"));
  expect(reason.value).toBe("Original");
  const described = (reason.getAttribute("aria-describedby") ?? "").split(" ");
  expect(described.map((id) => document.getElementById(id)?.textContent)).toContain("Check the reason");
  await typeInto(reason, "Corrected");
  await act(async () => submit.click());
  expect(send.mock.calls.map(([, request]) => request.reason)).toEqual(["Original", "Corrected"]);
});

it("shows the change before and after with its risk, and sends a picked reason", async () => {
  const send = vi.fn().mockResolvedValue({ data: "Changed", replayed: false });
  const { unmount } = await renderInDom(
    <ChangeDialog
      title="Edit"
      operation="change-diff"
      action="Save"
      diff={[{ label: "Who can sign up", before: "Invite code only", after: "Open" }]}
      warn="Open registration lets anyone in."
      read={() => null}
      send={send}
      done={(result: string) => result}
      onClose={vi.fn()}
    />,
  );
  mounted.push(unmount);
  const { dialog, reason, submit } = parts();
  expect(dialog.querySelector("del")?.textContent).toBe("Invite code only");
  expect(dialog.querySelector("ins")?.textContent).toBe("Open");
  expect(dialog.textContent).toContain("Open registration lets anyone in.");
  await act(async () => submit.click());
  expect(send).not.toHaveBeenCalled();
  const pick = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Incident response");
  await act(async () => pick?.click());
  expect(reason.value).toBe("Incident response");
  await act(async () => submit.click());
  expect(send.mock.calls[0]?.[1].reason).toBe("Incident response");
});

// suspend makes a change with a toast and an undo, and presses Undo in the toast that follows if it has one. A reason of
// of null is a platform that does not ask for one, and none typed.
async function suspend(
  undo: (out: unknown) => Promise<unknown>,
  {
    operation = `change-undo-${Math.random()}`,
    written = "Abuse report",
  }: { operation?: string; written?: string | null } = {},
) {
  platform.reasonRequired = written !== null;
  const onClose = vi.fn();
  const send = vi.fn().mockResolvedValue({ data: { suspended: true }, replayed: false });
  const { unmount } = await renderInDom(
    <>
      <ChangeDialog
        title="Suspend"
        operation={operation}
        action="Suspend"
        read={() => null}
        send={send}
        done={() => "Suspended"}
        toast={() => "Calls suspended"}
        undo={undo}
        onClose={onClose}
      />
      <Toasts />
    </>,
  );
  mounted.push(unmount);
  const { reason, submit } = parts();
  if (written !== null) await typeInto(reason, written);
  await act(async () => submit.click());
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  const status = document.querySelector("[role=status]") as HTMLElement;
  expect(status.textContent).toContain("Calls suspended");
  const press = [...status.querySelectorAll("button")].find((button) => button.textContent === "Undo");
  await act(async () => press?.click());
  return { send, undoOffered: press !== undefined };
}

it.each([
  ["a toast that does not take the replay in hand says the generic line", false, "Already in effect"],
  ["a toast that takes it in hand is made for a replayed answer too", true, "Done, 1 refused"],
])("%s", async (_, tellsReplay, said) => {
  const { unmount } = await renderInDom(
    <>
      <ChangeDialog
        title="Several"
        operation={`change-replay-${Math.random()}`}
        action="Go"
        read={() => null}
        send={vi.fn().mockResolvedValue({ data: "plan", replayed: true })}
        done={() => "Done"}
        toast={(_out, replayed) => (replayed ? "Done, 1 refused" : "fresh")}
        tellsReplay={tellsReplay}
        onClose={vi.fn()}
      />
      <Toasts />
    </>,
  );
  mounted.push(unmount);
  const { reason, submit } = parts();
  await typeInto(reason, "Reason");
  await act(async () => submit.click());
  await vi.waitFor(() => expect(document.querySelector("[role=status]")?.textContent).toContain(said));
});

it("says a change in a toast and closes; undo sends the inverse at once with the reason marked as its own", async () => {
  const undo = vi.fn().mockResolvedValue(undefined);
  const { send } = await suspend(undo);
  expect(undo).toHaveBeenCalledTimes(1);
  const [out, context] = undo.mock.calls[0] ?? [];
  expect(out).toEqual({ suspended: true });
  expect(context.reason).toBe("Undo: Abuse report");
  // the undo is a change of its own, under its own key
  expect(context.key).not.toBe(send.mock.calls[0]?.[1].key);
  expect(zh.change.undoReason).toBe("撤销：{{reason}}");
  await vi.waitFor(() => expect(document.querySelector("[role=status]")?.textContent).toContain("Undone"));
});

it("says an undo whose answer was lost may have been done, and sends it once", async () => {
  const undo = vi.fn().mockRejectedValue(new ApiError(503, null, {}));
  await suspend(undo);
  await vi.waitFor(() =>
    expect(document.querySelector("[role=alert]")?.textContent).toContain("It isn’t known whether the undo"),
  );
  expect(undo).toHaveBeenCalledTimes(1);
});

it("undoes a change whose reason the dialog wrote with that sentence, marked as the undo's", async () => {
  const undo = vi.fn().mockResolvedValue(undefined);
  await suspend(undo, { written: null });
  expect(undo.mock.calls[0]?.[1].reason).toBe("Undo: Suspend");
});

it.each(["credit-grant:acc", "source-class-retire:x", "approve-refund:r"])(
  "offers no undo for %s even when the page gives one: nothing takes it back",
  async (operation) => {
    const undo = vi.fn().mockResolvedValue(undefined);
    expect((await suspend(undo, { operation })).undoOffered).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  },
);
