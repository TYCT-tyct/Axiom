import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminSiteQuery } from "./queries";

// useAdminBrand is the site's name and logo, as every admin page shows them. Until the public brand arrives, or on a
// node of the release before `getAdminSite`, it is the platform's name and no logo.
export function useAdminBrand() {
  const { t } = useTranslation();
  const site = useQuery(adminSiteQuery);
  return site.data
    ? { name: site.data.name || t("brandName"), logo_url: site.data.logo_url }
    : { name: t("brandName") };
}

// The version this build ships in, as `axiom version` prints it ("axiom v1.8.2") without the program's name; none when
// the build is not stamped.
export const buildVersion = () => __AXIOM_VERSION__.replace(/^axiom /, "") || undefined;

// The line under a sign-in card: the site's admin and the version this build ships in (adAuth's .adauf).
export function useAuthColophon() {
  const { t } = useTranslation();
  const name = useQuery(adminSiteQuery).data?.name || "Axiom";
  const version = buildVersion();
  return version ? t("signIn.colophonVersion", { name, version }) : t("signIn.colophon", { name });
}
