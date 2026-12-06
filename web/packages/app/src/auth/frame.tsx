import { AuthPage, LinkButton, useBrandStyle } from "@axiom/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SignOutError } from "../parts";
import { useSignOut } from "../session";

// What names the site on a page of the app: its name and logo, which the app's site settings give (none: the default),
// and the console's brand colour. The console reads them from getSite and the admin from its public getAdminSite, both
// before a session exists; the admin has no brand colour to read.
export type Brand = { name?: string; logo_url?: string; brand_color?: string } | undefined;

// AuthFrame is the page around a sign-in or two-step form (@axiom/ui AuthPage), in the site's brand.
// colophon is the app's line under the card, its name and version.
export function AuthFrame({
  title,
  description,
  note,
  footer,
  colophon,
  brand,
  children,
}: {
  title: string;
  description?: string;
  note?: string;
  footer?: ReactNode;
  colophon?: string;
  brand?: Brand;
  children: ReactNode;
}) {
  useBrandStyle(brand?.brand_color);
  return (
    <AuthPage
      title={title}
      description={description}
      note={note}
      footer={footer}
      colophon={colophon}
      name={brand?.name}
      logoUrl={brand?.logo_url}
    >
      {children}
    </AuthPage>
  );
}

// OtherAccount ends the session of a visitor who stopped halfway, to start again as someone else.
export function OtherAccount() {
  const { t } = useTranslation("common");
  const signOut = useSignOut();
  return (
    <>
      <LinkButton onClick={() => signOut.mutate()} disabled={signOut.isPending}>
        {t("auth.mfa.otherAccount")}
      </LinkButton>
      <SignOutError error={signOut.error} />
    </>
  );
}
