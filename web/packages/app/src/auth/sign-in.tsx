import { FormError, Stack, SubmitButton, TextField } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useErrors } from "../errors";
import { readForm } from "../forms";
import { Gate, useSignIn, useSignInEnded } from "../session";
import { AuthFrame, type Brand } from "./frame";

// What an app says on its sign-in page: what it is for (description), and optionally its own title and button, a note
// under the form, an example address in the email field, and its line under the card (AuthFrame).
type Words = {
  description: string;
  title?: string;
  submit?: string;
  note?: string;
  emailPlaceholder?: string;
  colophon?: string;
};

// SignInPage is the page of an app's guests, in the app's words.
export function SignInPage({ brand, ...words }: Words & { brand?: Brand }) {
  return (
    <Gate stage="guest">
      <SignInForm words={words} brand={brand} />
    </Gate>
  );
}

function SignInForm({ words, brand }: { words: Words; brand?: Brand }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const [missing, setMissing] = useState(false);
  const signIn = useSignIn();
  const ended = useSignInEnded();
  return (
    <AuthFrame
      title={words.title ?? t("auth.signIn.title")}
      description={ended ? t("auth.signIn.ended") : words.description}
      note={words.note}
      colophon={words.colophon}
      brand={brand}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const { email = "", password = "" } = readForm(event.currentTarget);
          setMissing(!email.trim() || !password);
          if (email.trim() && password && !signIn.isPending) {
            signIn.mutate({ email: email.trim(), password });
          }
        }}
      >
        <Stack gap={16}>
          {signIn.isError || missing ? (
            <FormError>{missing ? t("auth.missing") : errors.message(signIn.error)}</FormError>
          ) : null}
          <TextField
            label={t("auth.email")}
            name="email"
            placeholder={words.emailPlaceholder}
            autoComplete="username"
            inputMode="email"
          />
          <TextField label={t("auth.password")} name="password" type="password" autoComplete="current-password" />
          <SubmitButton pending={signIn.isPending} wide>
            {words.submit ?? t("auth.signIn.submit")}
          </SubmitButton>
        </Stack>
      </form>
    </AuthFrame>
  );
}
