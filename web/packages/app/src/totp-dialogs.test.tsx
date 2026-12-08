// @vitest-environment jsdom
import type { AuthApi } from "@axiom/api/auth";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RecoveryCodesHost } from "./recovery-codes";
import { AuthProvider, type Session } from "./session";
import { ReplaceTotpDialog } from "./totp-dialogs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

const unused = async () => {
  throw new Error("unused");
};

// Replacing the authenticator sends the new secret with both codes trimmed, refuses to send without the current one,
// and shows the recovery codes the change made once it lands.
it("replaces the authenticator with the current and the new code", async () => {
  const replaceTotp = vi.fn(async () => ({ csrf_token: "csrf-2", recovery_codes: ["aaaa-bbbb-cccc-dddd"] }));
  const api: AuthApi = {
    session: unused,
    signIn: unused,
    verifyMfa: unused,
    signOut: unused,
    beginTotpSetup: unused,
    confirmTotpSetup: unused,
    regenerateRecoveryCodes: unused,
    replaceTotp,
    version: unused,
  };
  const client = new QueryClient();
  client.setQueryData(["session"], {
    user: { id: "user_a", email: "a@example.com", invite_code: "invite" },
    account: "acct_a",
    level: "mfa",
    mfa_enabled: true,
    csrf_token: "csrf-1",
    expires_at: "2026-12-04T00:00:00Z",
    permissions: [],
  } satisfies Session);
  const onClose = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <AuthProvider api={api} requiresMfa requiresConsent={false}>
          <RecoveryCodesHost>
            <ReplaceTotpDialog setup={{ secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/x" }} onClose={onClose} />
          </RecoveryCodesHost>
        </AuthProvider>
      </QueryClientProvider>,
    );
  });
  const field = (name: string) =>
    container.querySelector<HTMLInputElement>(`input[name="${name}"]`) as HTMLInputElement;
  const submit = () => container.querySelector("form")?.requestSubmit();
  field("code").value = "654321";
  await act(async () => submit());
  expect(replaceTotp).not.toHaveBeenCalled();
  expect(container.textContent).toContain("security.replace.currentMissing");

  field("current").value = " aaaa-bbbb-cccc-dddd ";
  field("code").value = " 654321 ";
  await act(async () => submit());
  expect(replaceTotp).toHaveBeenCalledWith(
    { secret: "JBSWY3DPEHPK3PXP", current_code: "aaaa-bbbb-cccc-dddd", code: "654321" },
    expect.anything(),
  );
  expect(onClose).toHaveBeenCalled();
  // the dialog that shows them is code loaded when there are codes to show
  await vi.waitFor(() => expect(container.textContent).toContain("aaaa-bbbb-cccc-dddd"));
  await act(async () => root.unmount());
  container.remove();
});
