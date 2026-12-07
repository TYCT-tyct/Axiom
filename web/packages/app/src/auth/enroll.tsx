import { Button, FormError } from "@axiom/ui";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useErrors } from "../errors";
import { Gate } from "../session";
import { TotpSetup, useBeginTotp } from "../totp-dialogs";
import { AuthFrame, type Brand, OtherAccount } from "./frame";

// EnrollPage is where a surface that requires two-step verification sends a user who has none: the password was right,
// but nothing here opens until a factor is set up. Setting it up replaces the session with one that has passed it, and
// the gate then moves the user on.
// colophon is the app's line under the card (AuthFrame), as on the sign-in and two-step pages.
export function EnrollPage({ brand, title, colophon }: { brand?: Brand; title?: string; colophon?: string }) {
  return (
    <Gate stage="enroll">
      <EnrollForm brand={brand} title={title} colophon={colophon} />
    </Gate>
  );
}

function EnrollForm({ brand, title, colophon }: { brand?: Brand; title?: string; colophon?: string }) {
  const { t } = useTranslation("common");
  const errors = useErrors();
  const begin = useBeginTotp();
  const { mutate } = begin;
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutate();
  }, [mutate]);
  return (
    <AuthFrame
      title={title ?? t("auth.enroll.title")}
      description={t("auth.enroll.description")}
      brand={brand}
      colophon={colophon}
      footer={<OtherAccount />}
    >
      {begin.isError ? (
        <>
          <FormError>{errors.message(begin.error)}</FormError>
          <Button size="md" onClick={() => mutate()}>
            {t("state.retry")}
          </Button>
        </>
      ) : begin.data ? (
        <TotpSetup setup={begin.data} />
      ) : (
        <p role="status">{t("state.loading")}</p>
      )}
    </AuthFrame>
  );
}
