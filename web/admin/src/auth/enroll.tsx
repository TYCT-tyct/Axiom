import { EnrollPage } from "@axiom/app";
import { useTranslation } from "react-i18next";
import { useAdminBrand, useAuthColophon } from "../brand";

export default function Enroll() {
  const { t } = useTranslation();
  return <EnrollPage title={t("signIn.enroll")} brand={useAdminBrand()} colophon={useAuthColophon()} />;
}
