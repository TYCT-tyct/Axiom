import { can, useSession } from "@axiom/app";
import { ForbiddenState } from "@axiom/ui";
import { type RegisteredRouter, useChildMatches } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { permissionsForPage } from "../nav";

export function RouteGuard({ children }: { children: ReactNode }) {
  const path = useChildMatches<RegisteredRouter, string>({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  const session = useSession();
  // Home sends operators to their first accessible page when they cannot read the dashboard.
  const permissions = path === "/" ? undefined : permissionsForPage(path);
  return permissions?.some((permission) => !can(session, permission)) ? <ForbiddenState page /> : children;
}
