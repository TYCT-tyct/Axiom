import { MfaPage } from "@axiom/app";
import { useAdminBrand, useAuthColophon } from "../brand";

export default function Mfa() {
  return <MfaPage brand={useAdminBrand()} colophon={useAuthColophon()} />;
}
