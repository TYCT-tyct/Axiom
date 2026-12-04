import { ApiError, type Schemas, setCsrfToken } from "@axiom/api";
import { consoleAuth } from "@axiom/api/auth";
import { useCallback, useEffect, useState } from "react";

// Who is looking at a public page (models, docs): the bar shows the way in to a guest and the console and the avatar
// to a member (topbar board). Until the session is read the bar keeps its place and shows neither. A session still
// waiting for its second step is not in yet; a failed read is taken for a guest, who can still sign in.
export type Visitor =
  | { status: "pending" }
  | { status: "guest" }
  | { status: "member"; session: Schemas["Session"]; signOut: () => void };

// takeCsrfToken reads the session once for its CSRF token, for a write from a page that did not read the session (the
// home page's search): a request that carries the session's cookie without the token is refused. A guest has no
// session, so there is nothing to take and the write goes without one.
export async function takeCsrfToken(): Promise<void> {
  try {
    setCsrfToken((await consoleAuth.session(new AbortController().signal)).csrf_token);
  } catch {
    // no session: the write is the guest's
  }
}

export function useVisitor(): Visitor {
  const [session, setSession] = useState<Schemas["Session"] | null | undefined>(undefined);
  useEffect(() => {
    const call = new AbortController();
    consoleAuth.session(call.signal).then(
      (found) => {
        setCsrfToken(found.csrf_token);
        setSession(found.level === "pending_mfa" ? null : found);
      },
      () => {
        if (!call.signal.aborted) setSession(null);
      },
    );
    return () => call.abort();
  }, []);
  const signOut = useCallback(() => {
    consoleAuth.signOut().then(
      () => {
        setCsrfToken("");
        setSession(null);
      },
      // a sign-out refused for want of a session leaves the visitor a guest all the same
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 401) setSession(null);
      },
    );
  }, []);
  if (session === undefined) return { status: "pending" };
  return session ? { status: "member", session, signOut } : { status: "guest" };
}
