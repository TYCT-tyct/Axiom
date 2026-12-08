import { SignInPage } from "@axiom/app";
import { useTranslation } from "react-i18next";
import { useAdminBrand, useAuthColophon } from "../brand";

export default function SignIn() {
  const { t } = useTranslation();
  return (
    <SignInPage
      brand={useAdminBrand()}
      title={t("signIn.title")}
      description={t("signIn.description")}
      submit={t("signIn.submit")}
      note={t("signIn.note")}
      emailPlaceholder={t("signIn.emailPlaceholder")}
      colophon={useAuthColophon()}
    />
  );
}
