import type { components } from "../packages/api/src/console.gen.ts";
import { type AuthState, breaks, fail } from "./mock.ts";

// The answers to the Session tag, which both surfaces offer under their own path with the same shapes. A person signs in
// as a user chosen by the email typed: a plain one, one with two-step verification, and one that is rate limited.

type Schemas = components["schemas"];

export const knownEmail = "user@example.com";
export const knownPassword = "correct horse battery";
export const mfaEmail = "mfa@example.com";
// two-step verification with a passkey and no authenticator app
export const passkeyEmail = "passkey@example.com";
export const limitedEmail = "limited@example.com";

export const userId = (n: number) => `user_${String(n).repeat(26)}` as Schemas["UserId"];
export const accountId = (n: number) => `acct_${String(n).repeat(26)}` as Schemas["AccountId"];

export function authState(permissions: string[]): AuthState {
  return {
    level: "none",
    account: 0,
    csrf: "",
    csrfCount: 0,
    user: {
      email: knownEmail,
      password: knownPassword,
      inviteCode: "AXIOM-7K2Q",
      mfaCode: "123456",
      recoveryCode: "aaaa-bbbb-cccc-dddd",
    },
    mfaEnabled: false,
    permissions,
    version: process.env.AXIOM_VERSION ?? "",
    log: [],
    stored: new Map(),
    dropReplies: 0,
  };
}

export function grant(state: AuthState, status: Schemas["SessionGrant"]["status"]): Schemas["SessionGrant"] {
  state.csrfCount += 1;
  state.csrf = `csrf-${state.csrfCount}`;
  return { status, csrf_token: state.csrf };
}

export const session = (
  state: AuthState & { legal?: Schemas["LegalDocument"][]; legalAccepted?: boolean; passkeys?: Schemas["Passkey"][] },
): Schemas["Session"] => {
  const totp = state.totpEnabled ?? state.mfaEnabled;
  return {
    user: { id: userId(state.account), email: state.user.email, invite_code: state.user.inviteCode },
    account: accountId(state.account),
    level: state.level === "none" ? "password" : state.level,
    mfa_enabled: totp || (state.passkeys?.length ?? 0) > 0,
    ...(state.legacySession ? {} : { totp_enabled: totp }),
    csrf_token: state.csrf,
    expires_at: "2026-10-15T00:00:00Z",
    permissions: state.permissions,
    // the admin specs fill in every reason, as the platform setting asks; the console ignores the field
    reason_required: true,
    // and type the name a removal asks for, so the specs walk the stricter path
    confirm_by_name: true,
    consent:
      state.legal && state.legal.length > 0
        ? {
            required: state.legalAccepted
              ? []
              : state.legal.map(({ kind, locale, version }) => ({ kind, locale, version })),
          }
        : undefined,
  };
};

export const recoveryCodes = Array.from({ length: 10 }, (_, i) => `abcd-efgh-ijkl-${String(1000 + i)}`);

type WithState<B> = { body: B; state: AuthState };

// Sign-in is decided by the email: a known user, one with two-step verification (which waits for its second step), one
// that is rate limited; any other email, or a wrong password, is refused alike.
export function signIn({ body, state }: WithState<Schemas["SignInRequest"]>) {
  if (body.email.length < 3) return breaks("/email");
  if (body.email === limitedEmail) {
    return fail(429, "rate_limited", { "Retry-After": "30" });
  }
  // an account a registration made signs in as itself
  if (state.registered?.get(body.email) === body.password) {
    state.user.email = body.email;
    state.user.password = body.password;
  }
  if (
    body.password !== state.user.password ||
    ![knownEmail, mfaEmail, passkeyEmail, state.user.email].includes(body.email)
  ) {
    return fail(401, "invalid_credentials");
  }
  state.mfaEnabled = body.email === mfaEmail || body.email === passkeyEmail;
  state.totpEnabled = body.email === mfaEmail;
  state.level = state.mfaEnabled ? "pending_mfa" : "password";
  state.codeTries = 0;
  return { status: 200, json: grant(state, state.mfaEnabled ? "mfa_required" : "signed_in") } as const;
}

// A pending session takes five wrong codes; after them it is over, and even a right code is refused as unauthenticated.
export function verifyMfa({ body, state }: WithState<Schemas["MfaRequest"]>) {
  const code = body.code.toLowerCase();
  if ((state.codeTries ?? 0) >= 5) {
    return fail(401, "unauthenticated");
  }
  if (code !== state.user.mfaCode && code !== state.user.recoveryCode) {
    state.codeTries = (state.codeTries ?? 0) + 1;
    return fail(401, "invalid_code");
  }
  state.level = "mfa";
  return { status: 200, json: grant(state, "signed_in") } as const;
}

export function signOut({ state }: { state: AuthState }) {
  state.level = "none";
  return { status: 204 as const, json: undefined };
}

export const totpSetup = () => ({
  status: 200 as const,
  json: {
    secret: "JBSWY3DPEHPK3PXP",
    uri: "otpauth://totp/Axiom:user@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Axiom",
  },
});

export function confirmTotp({ body, state }: WithState<Schemas["TotpConfirmRequest"]>) {
  if (body.password !== state.user.password) {
    return fail(401, "invalid_credentials");
  }
  if (body.code !== state.user.mfaCode) {
    return fail(401, "invalid_code");
  }
  if (state.totpEnabled ?? state.mfaEnabled) return fail(409, "conflict");
  state.mfaEnabled = true;
  state.totpEnabled = true;
  state.level = "mfa";
  const { csrf_token } = grant(state, "signed_in");
  return { status: 200, json: { csrf_token, recovery_codes: recoveryCodes } } as const;
}

export function regenerate({ body, state }: WithState<Schemas["RecoveryCodesRequest"]>) {
  if (body.code !== state.user.mfaCode) {
    return fail(401, "invalid_code");
  }
  const { csrf_token } = grant(state, "signed_in");
  return { status: 200, json: { csrf_token, recovery_codes: recoveryCodes.toReversed() } } as const;
}

export const signedInAs = (state: AuthState, level: "password" | "mfa" = "password") => {
  state.level = level;
  state.csrf = "csrf-0";
};
