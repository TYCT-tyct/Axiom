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
export function EnrollPage({ brand, title }: { brand?: Brand; title?: string }) {
  return (
    <Gate stage="enroll">
      <EnrollForm brand={brand} title={title} />
    </Gate>
  );
}

function EnrollForm({ brand, title }: { brand?: Brand; title?: string }) {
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
